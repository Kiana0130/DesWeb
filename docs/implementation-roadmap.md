# Implementation Roadmap — Cahaya Maspul

> **Versi:** 1.3 (Revisi Final Fase 0)  
> **Status:** Rencana implementasi bertahap menunggu persetujuan Owner untuk masuk ke Fase 1  
> **Acuan:** `prd.md`, `agent.md`, `docs/business-rules.md`, `docs/erd.md`, `docs/system-architecture.md`, `docs/api-specification.md`

> [!IMPORTANT]
> Dokumen ini adalah rencana kerja. **Belum ada** backend, database, migrasi, atau aplikasi mobile yang dibangun pada tahap ini. Implementasi akan dijalankan satu fase (atau sub-task) pada satu waktu sesuai instruksi eksplisit Owner.

---

## 1. Peta Ketergantungan Antar-Fase

```mermaid
flowchart TD
    F0["Fase 0: Desain, Aturan Bisnis & Keputusan Owner\n(Saat Ini - Revisi v1.3)"]
    F1["Fase 1: Migrasi Struktur Repo + Fondasi Backend\n(Bootstrap Owner, Auth/RBAC, Device Enrollment,\nComposite FKs, Master Produk/Unit/Kode)"]
    F2["Fase 2: Engine Inventaris, MWA, Rekonsiliasi Ledger,\nTwo-Phase Idempotency, Payments Ledger,\nCheckout POS & Reservasi Web Order"]
    F3["Fase 3: Integrasi Website Vue (Pelanggan & Admin)\nke REST API /api/v1"]
    F4["Fase 4: Aplikasi Mobile POS Android (Flutter)\n(UUID Keystore, Enrollment PENDING->ACTIVE,\nSync SQLite, Scan, Cart, Checkout, Struk)"]
    F5["Fase 5: Uji Multi-Device (5 HP), Resilience,\nOffline-Online Revalidation & Printer Thermal"]
    F6["Fase 6: Laporan HPP/Laba Konsisten, Audit UI,\nBackup/Restore, Stok Opname Awal & UAT Owner"]

    F0 --> F1
    F1 --> F2
    F2 --> F3
    F2 --> F4
    F3 --> F6
    F4 --> F5
    F5 --> F6
```

*Catatan paralelisme:* Setelah **Fase 2** lulus seluruh integration test backend, **Fase 3 (Website Vue)** dan **Fase 4 (Flutter POS)** dapat dikerjakan berurutan maupun paralel karena keduanya mengonsumsi kontrak REST API `/api/v1` yang sama.

---

## 2. Rincian Fase, Deliverables, Dependensi & Definition of Done

### Fase 0 — Finalisasi Aturan Bisnis & Spesifikasi Teknis *(Revisi v1.3 Selesai)*
- **Deliverables:** `docs/business-rules.md`, `docs/erd.md`, `docs/api-specification.md`, `docs/system-architecture.md`, `docs/implementation-roadmap.md`.
- **Gate menuju Fase 1:** Owner meninjau dan menyetujui:
  1. Rekomendasi struktur monorepo (`apps/web`, `apps/api`, `apps/mobile`, `docs/`, `infra/`) dan izin migrasi `DesWeb/` → `apps/web/`.
  2. Kelima dokumen desain v1.3 termasuk bootstrap Owner, device enrollment UUID, cakupan penuh two-phase idempotency (termasuk `PATCH /web-orders/:id/status` serta semantik `scope`/`actor_scope`), pemisahan aturan `payment_status` POS vs Website + larangan overpayment Website v1, web order cost snapshot, composite FKs, dan rekonsiliasi stok termasuk deteksi sequence gap & rantai biaya MWA.
  3. Keputusan `OPEN-02`, `OPEN-03`, dan `OPEN-04` diperlukan sebelum implementasi Fase 2; `OPEN-01` sebelum staging/produksi (Fase 5–6).

---

### Fase 1 — Penataan Repo & Fondasi Backend + Master Data
- **Dependensi:** Persetujuan Fase 0.
- **Ruang lingkup:**
  1. **Migrasi struktur aman:** `git mv DesWeb apps/web`, perbarui referensi path di dokumentasi root, verifikasi build `apps/web` tanpa regresi.
  2. **Lingkungan dev lokal:** `infra/docker-compose.yml` (PostgreSQL 16 + MinIO lokal) dan `.env.example` (tanpa secret).
  3. **Bootstrap `apps/api` (NestJS + TypeScript):** konfigurasi env, validasi DTO, error filter terstandar, structured logging, health endpoints, ekspor OpenAPI 3.1.
  4. **Migrasi DB Batch 1 (dengan Composite Unique & Composite FK):** `store_settings`, `users`, `refresh_tokens`, `devices` (`device_identifier UUID`), `categories`, `products`, `stock_pools` (`UNIQUE (id, product_id)`, `last_movement_seq`), `product_units` (`FOREIGN KEY (stock_pool_id, product_id)` + `UNIQUE (id, product_id, stock_pool_id)`), `product_codes` (partial unique aktif), `price_histories`, `audit_logs`.
  5. **Initial Owner Bootstrap CLI (`bootstrap:owner`):** script server-side satu kali tanpa endpoint registrasi Owner publik; idempotent & menolak membuat Owner kedua; inisialisasi `store_settings`.
  6. **Modul Auth, RBAC & Device Enrollment:** Argon2id, JWT scoped (`WEB_ADMIN`, `POS_PENDING`, `POS_ACTIVE`), auto-enrollment perangkat baru ke `PENDING` saat Cashier login, pembatasan ketat `DeviceGuard` untuk `POS_PENDING`, upgrade sesi (`POST /auth/session/upgrade`), refresh token rotation, aktivasi dengan lock kuota `store_settings`, dan pencabutan langsung (`REVOKED`).
  7. **Modul Katalog:** CRUD kategori, produk, upload foto, multi-satuan, barcode pabrik/QR internal, riwayat perubahan harga baku + audit log.
- **Definition of Done (DoD):**
  - Migrasi berjalan bersih pada PostgreSQL kosong; uji constraint membuktikan PostgreSQL menolak `product_unit` lintas `product_id`.
  - Uji `bootstrap:owner` lulus (berhasil pertama kali, menolak eksekusi ulang) dan tidak ada rute registrasi Owner publik.
  - Uji device enrollment lulus: perangkat `PENDING` dapat memanggil `GET /auth/me` tetapi ditolak `403 DEVICE_NOT_ACTIVE` pada `/api/v1/pos/*`; setelah Owner aktivasi, sesi dapat di-upgrade ke `POS_ACTIVE`; uji paralel aktivasi tidak melebihi kuota perangkat.
  - Uji RBAC lulus (`CASHIER` ditolak `403 FORBIDDEN_ROLE` pada endpoint `OWNER`).
  - Build `apps/web` tetap hijau (0 regresi).

---

### Fase 2 — Engine Inventaris, MWA, Rekonsiliasi, Payments Ledger, POS & Web Orders
- **Dependensi:** Fase 1 selesai + keputusan `OPEN-02`, `OPEN-03`, `OPEN-04`.
- **Ruang lingkup:**
  1. **Migrasi DB Batch 2 (dengan Composite FK & Ledger Constraints):** `stock_movements` (`UNIQUE (stock_pool_id, pool_seq)`), `package_breaks` (composite FK ganda ke `stock_pools` produk sama), `purchases`, `purchase_items` (composite FK ke `stock_pools` & opsional `product_units`), `sales`, `sale_items` (composite FK ke `product_units`), `sale_returns`, `sale_return_items` (composite FK ke `sale_returns` & `sale_items`), `web_orders`, `web_order_items` (composite FK ke `product_units` + cost snapshot nullable), `payments` (ledger arus uang `IN`/`OUT`, `PENDING`/`COMPLETED`/`CANCELLED`), `idempotency_records` (sumber kebenaran tunggal).
  2. **Two-Phase Idempotency Service (`idempotency_records` tunggal):** diterapkan pada seluruh 10 endpoint mutasi stok & arus uang (`POST /pos/sales`, `POST /pos/sales/:id/returns`, `POST /public/web-orders`, `PATCH /web-orders/:id/status` memakai `resource_type = 'WEB_ORDER'`, `POST /inventory/opening-balance`, `POST /inventory/adjustments`, `POST /inventory/package-breaks`, `POST /purchases/:id/receive`, `POST /web-orders/:id/payments`, dan `PATCH /payments/:id/confirm`): penentuan server-side `scope` (method + template operasi) dan `actor_scope` (`user:<UUID>` / `public:web-order`, tanpa IP address), Tx 1 commit klaim (`PROCESSING` + `locked_until`), deteksi `IDEMPOTENCY_KEY_CONFLICT` / `IDEMPOTENCY_IN_PROGRESS`, stale-lease recovery, dan Tx 2 atomic business + `COMPLETED` + response replay (`X-Idempotent-Replayed: true`).
  3. **Modul Inventaris, MWA & Rekonsiliasi:** `OPENING_BALANCE`, `purchases` → `PURCHASE_IN` + MWA, `ADJUSTMENT_IN/OUT`, `package_breaks` atomik, low-stock alerts, daftar belanja otomatis, `POST /api/v1/inventory/reconcile` (mencakup pool baru `last_movement_seq = 0`, deteksi sequence gap `COUNT`/`MIN`/`MAX`/`LAG`, kontinuitas saldo & rantai `avg_cost_before = LAG(avg_cost_after)`, serta reservasi aktif), dan cron rekonsiliasi harian.
  4. **Modul Payments Ledger & Retur:** `IN` payment (single & split), `OUT` refund (partial & full, split refund), pembatalan pembayaran `PENDING` (`CANCELLED`), immutability pembayaran `COMPLETED`, larangan overpayment Website v1 dengan lock `SELECT ... FROM web_orders FOR UPDATE` (`422 PAYMENT_EXCEEDS_ORDER_TOTAL`), dan pemisahan aturan kalkulasi `payment_status`: POS (`paid` wajib lunas saat dibuat → `partially_refunded` / `refunded`) vs Website (`unpaid` | `partially_paid` | `paid` saat `total_paid = total_amount` | `partially_refunded` | `refunded`).
  5. **Modul POS & Pesanan Website:** delta sync katalog, lookup barcode/QR, `POST /pos/cart/validate`, checkout POS atomik (`FOR UPDATE ORDER BY id ASC`), retur/reversal berotorisasi `OWNER`, serta siklus pesanan website (`baru` → `diproses` reservasi → `siap_diambil` → `selesai` `WEB_ORDER_FULFILL` + penetapan `avg_unit_cost_snapshot` & `line_cost_total` / `dibatalkan` lepas reservasi).
- **Definition of Done (DoD):**
  - Integration tests lulus untuk seluruh skenario kritis:
    - Composite FK menolak `sale_items`, `web_order_items`, `purchase_items`, dan `package_breaks` lintas produk/pool di level PostgreSQL.
    - Konversi stok gabungan, pecahan (`allow_fractional_qty`), pemecahan kemasan atomik, dan akurasi MWA.
    - Uji concurrency nyata: dua checkout paralel membeli stok terakhir → tepat 1 sukses, 1 ditolak `409 INSUFFICIENT_STOCK`, stok tidak negatif.
    - Uji Two-Phase Idempotency lintas seluruh 10 endpoint mutasi stok & arus uang (checkout, retur, pembuatan web order, **`PATCH /web-orders/:id/status`** untuk `WEB_ORDER_RESERVE`/`WEB_ORDER_RELEASE`/`WEB_ORDER_FULFILL`, opening-balance, adjustment, package-break, purchase receive, web order payment, payment confirm): paralel → `409 IDEMPOTENCY_IN_PROGRESS`; retry selesai → replay `X-Idempotent-Replayed: true`; payload atau target `:id` beda → `409 IDEMPOTENCY_KEY_CONFLICT`; stale lease → recovery bersih; verifikasi `scope`/`actor_scope` ditetapkan server (`user:<UUID>` / `public:web-order`, bukan client/IP).
    - Uji ledger `payments`, pemisahan `payment_status`, & larangan overpayment Website v1: POS menolak checkout bila pembayaran belum lunas dan selalu mulai dari `paid` (lalu `partially_refunded`/`refunded`); Website mendukung `unpaid`/`partially_paid`/`paid` (`total_paid = total_amount`)/`partially_refunded`/`refunded`, menolak pembayaran/konfirmasi melebihi `total_amount` (`422 PAYMENT_EXCEEDS_ORDER_TOTAL`) termasuk skenario dua pembayaran/konfirmasi paralel (`web_orders FOR UPDATE`); cancel `PENDING` sukses; cancel `COMPLETED` ditolak `409 PAYMENT_IMMUTABLE`.
    - Uji web order: `avg_unit_cost_snapshot` tetap `NULL` sebelum `selesai`, terisi tepat saat `WEB_ORDER_FULFILL`, dan konsisten dengan `stock_movements`.
    - Uji `POST /inventory/reconcile`: lulus pada pool baru (`last_movement_seq = 0`) maupun pool bermutasi sehat, serta mendeteksi secara akurat simulasi sequence gap (`COUNT`/`MIN`/`MAX`/`LAG`), selisih agregat saldo, maupun putusnya rantai `avg_cost_after -> avg_cost_before`.

---

### Fase 3 — Integrasi Website Vue (`apps/web`) ke API
- **Dependensi:** Fase 1 & Fase 2 selesai (dan profil toko resmi tersedia untuk mengganti data demo `store.js`).
- **Ruang lingkup:**
  1. **API Client Layer (`src/api/`):** HTTP wrapper, refresh token otomatis, penanganan error terstandar, indikator loading/error/empty/stale.
  2. **Migrasi Auth & Konfigurasi:** hapus login demo hardcoded `DEMO_ADMIN`, hubungkan ke `/api/v1/auth/*`; ubah zona waktu [date.js](file:///mnt/shared/Semester%205/DESWEB/Tubes/DesWeb/DesWeb/src/utils/date.js) dari `Asia/Jakarta` ke `Asia/Makassar`; baca profil toko dari `/api/v1/public/store-profile`.
  3. **Upgrade Kanal Pelanggan:** katalog, detail produk (pilihan multi-satuan jual), keranjang dengan validasi harga/stok server, submit pesanan ke `POST /api/v1/public/web-orders` (dengan `Idempotency-Key`). Pertahankan UI/UX, layout, dan aset visual yang ada.
  4. **Upgrade Panel Admin Owner:**
     - Kelola kategori, produk, upload foto, multi-satuan, harga baku + riwayat harga, dan kode barcode/QR.
     - Modul Inventaris: stock pools, pemecahan kemasan, penyesuaian/opname, kartu stok (`stock_movements`), tombol verifikasi rekonsiliasi stok, peringatan stok menipis, daftar belanja otomatis, dan pembelian (`purchases`).
     - Upgrade Kelola Pesanan Website: kontrol terpisah `order_status` dan ledger `payments` (`PENDING` → `confirm`/`cancel`, `IN` split/DP, `OUT` refund, badge `partially_refunded`), serta status reservasi.
     - Modul Pengguna, Persetujuan Perangkat POS (`PENDING` → `ACTIVE` / `REVOKED` + ubah kuota), dan Pengaturan Toko.
     - Riwayat Transaksi POS & Retur/Reversal oleh Owner.
- **Definition of Done (DoD):**
  - Tidak ada lagi data operasional (produk, stok, pesanan, sesi admin) dari LocalStorage/seed dummy.
  - Seluruh alur pelanggan & admin teruji end-to-end melawan `apps/api`.
  - Build produksi `apps/web` & lint non-mutating lulus.

---

### Fase 4 — Aplikasi Mobile POS Android (`apps/mobile` — Flutter)
- **Dependensi:** Fase 2 selesai + keputusan `OPEN-05` (versi Android minimum & spesifikasi HP).
- **Ruang lingkup:**
  1. **Bootstrap Flutter Android:** struktur feature-based, generator UUID v4 acak disimpan di **Android Keystore (`flutter_secure_storage`)** (tanpa IMEI/hardware ID), dan SQLite lokal.
  2. **Auth & Enrollment UI:** login akun individual → layar *"Menunggu Persetujuan Owner"* saat `POS_PENDING` dengan cek status & upgrade sesi otomatis saat Owner mengaktifkan perangkat → penanganan `DEVICE_REVOKED`.
  3. **Sinkronisasi & Offline-Ready:** delta sync katalog ke SQLite, indikator status online/offline & waktu sync terakhir, pencarian manual & scan kamera barcode/QR yang memetakan tepat ke `product_unit`.
  4. **Keranjang, Override, Split Payment & Checkout Online:** draft keranjang di SQLite (badge jelas *"Draft Lokal — Belum Tersinkronisasi"*), dukungan kuantitas pecahan, pengajuan harga override + approval Owner, validasi ulang otomatis saat online (`POST /pos/cart/validate`), checkout final online dengan `Idempotency-Key`, input single/split payment (`CASH`, `BANK_TRANSFER`, `QRIS_MANUAL`), dan struk digital.
- **Definition of Done (DoD):**
  - APK terpasang dan teruji pada perangkat Android nyata.
  - Alur enrollment `PENDING -> ACTIVE` dan pemblokiran saat belum disetujui terverifikasi.
  - Scan barcode pabrik & QR internal memilih `product_unit` yang benar; mode offline mengunci checkout final secara tegas.
  - Unit & widget tests Flutter lulus.

---

### Fase 5 — Uji Multi-Perangkat, Resilience & Printer Thermal
- **Dependensi:** Fase 4 selesai + keputusan `OPEN-01` (staging Cloud) & `OPEN-06` (printer thermal).
- **Ruang lingkup:**
  1. **Integrasi Printer Thermal ESC/POS:** abstraksi Bluetooth dan/atau Wi-Fi/LAN (58 mm / 80 mm), template struk Bahasa Indonesia (waktu WITA), fitur cetak ulang struk.
  2. **Pengujian Kegagalan Printer:** memverifikasi gagal cetak tidak membatalkan atau menduplikasi transaksi.
  3. **Uji Lapangan 5 Perangkat:** 5 HP login akun kasir berbeda secara bersamaan ke staging Cloud, simulasi konflik stok terakhir, simulasi putus koneksi saat submit checkout (verifikasi replay `X-Idempotent-Replayed: true`).
- **Definition of Done (DoD):**
  - Semua skenario concurrency 5 HP, retry idempotency, dan offline→online lulus tanpa stok negatif atau transaksi ganda.
  - Struk thermal terbaca rapi pada hardware aktual dan transaksi tetap aman bila printer gagal.

---

### Fase 6 — Pelaporan Konsisten, Hardening, Backup/Restore & UAT Operasional
- **Dependensi:** Fase 3 & Fase 5 selesai + keputusan `OPEN-01` (Cloud produksi) & `OPEN-07` (retensi data).
- **Ruang lingkup:**
  1. **Modul Laporan & Audit:** endpoint & halaman dashboard/laporan Owner (penjualan harian/rentang, per produk, per kasir, arus kas ledger `payments` `IN`/`OUT`, HPP & laba kotor konsisten POS bersih + `web_orders` `selesai`, valuasi stok, status rekonsiliasi stok, viewer `audit_logs`, ekspor jika disetujui).
  2. **Deployment & Hardening Produksi:** bootstrap akun Owner pertama di produksi via CLI, HTTPS, rate limiting, CORS produksi, secret management, monitoring, cron rekonsiliasi stok harian, jadwal backup harian + uji restore penuh pada environment uji.
  3. **Onboarding Data Toko Nyata:** input profil resmi toko, master produk/satuan/barcode aktual, dan stok opname awal bersama Owner (tanpa data seed demo).
  4. **User Acceptance Testing (UAT):** verifikasi seluruh 17 Acceptance Criteria pada `prd.md` Bagian 11 bersama Owner dan anggota keluarga.
- **Definition of Done (DoD):**
  - Seluruh 17 Acceptance Criteria PRD lulus terdokumentasi.
  - Uji restore backup & rekonsiliasi stok lulus 100%.
  - Owner menyetujui go-live operasional.

---

## 3. Matriks Pemetaan Keputusan Terbuka vs Fase Terdampak

| ID | Keputusan Terbuka | Fase yang Diblokir | Status |
|---|---|---|---|
| `OPEN-01` | Provider Cloud, hosting, region, domain & anggaran | Fase 5 (staging Cloud) & Fase 6 (produksi) | Menunggu Owner |
| `OPEN-02` | Metode persetujuan override harga oleh Owner (PIN / remote / hybrid) | Fase 2 (API approval) & Fase 4 (UI POS) | Menunggu Owner |
| `OPEN-03` | Batas toleransi perubahan harga oleh Cashier (di atas modal) | Fase 2 (policy engine) | Menunggu Owner |
| `OPEN-04` | Kebijakan retur berdasarkan jenis transaksi | Fase 2 (validasi retur) & Fase 3 (UI admin) | Menunggu Owner |
| `OPEN-05` | Versi minimum Android & spesifikasi 5 HP kasir | Fase 4 (setup Flutter) | Menunggu Owner |
| `OPEN-06` | Model, konektivitas (Bluetooth vs Wi-Fi/LAN) & lebar kertas printer thermal | Fase 5 (integrasi cetak) | Menunggu Owner |
| `OPEN-07` | Kebijakan penyimpanan & retensi data + backup | Fase 6 (konfigurasi cleanup & backup) | Menunggu Owner |
| `PRD-10/11` | Kebutuhan ekspor PDF/Excel & profil toko resmi (alamat, WA, jam, peta, foto) | Fase 3 (profil toko) & Fase 6 (ekspor laporan) | Menunggu Owner |
