# Implementation Roadmap — Cahaya Maspul

> **Versi:** 1.9 (Keputusan Owner `OPEN-01` — VPS NVMe Jakarta 1 GB RAM Skema A + Bundle Deploy `infra/deploy/`)\
> **Status:** Fase 1–6A selesai; `OPEN-01` ditetapkan (**DECIDED**) dan konfigurasi deploy produksi `infra/deploy/` siap dieksekusi di VPS setelah domain `.my.id` disiapkan Owner; `OPEN-07` & `PRD-10/11` tetap menunggu Owner\
> **Acuan:** `prd.md`, `agent.md`, `docs/business-rules.md` (v1.9), `docs/erd.md` (v1.5), `docs/system-architecture.md` (v1.9), `docs/api-specification.md` (v1.8)

> [!IMPORTANT]
> Dokumen ini mencerminkan urutan kerja bertahap. Fase 1 s.d. Fase 5 serta **Fase 6A (Local/Pre-Deployment Completion)** telah diimplementasikan dan diuji pada lingkungan lokal. Deployment produksi, konfigurasi domain/HTTPS, off-site backup produksi, serta uji lapangan perangkat fisik (5 HP + AccessGO/EPPOS) belum dijalankan dan menunggu keputusan eksplisit Owner (`OPEN-01`, `OPEN-07`, `PRD-10/11`).

---

## 1. Peta Ketergantungan Antar-Fase

```mermaid
flowchart TD
    F0["Fase 0: Desain, Aturan Bisnis & Keputusan Owner\n(Selesai - Revisi v1.4)"]
    F1["Fase 1: Migrasi Struktur Repo + Fondasi Backend\n(Selesai: Bootstrap Owner, Auth/RBAC, Devices,\nComposite FKs Batch 1, Master Katalog & MinIO)"]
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

### Fase 0 — Finalisasi Aturan Bisnis & Spesifikasi Teknis *(Selesai — Revisi v1.4)*
- **Deliverables:** `docs/business-rules.md`, `docs/erd.md`, `docs/api-specification.md`, `docs/system-architecture.md`, `docs/implementation-roadmap.md`.
- **Status Gate:**
  1. Desain Fase 0 v1.3 telah disetujui Owner dan Fase 1 (Tahap 1–7) telah diselesaikan.
  2. Keputusan **`OPEN-02`**, **`OPEN-03`**, dan **`OPEN-04`** telah ditetapkan (**DECIDED**) dan disinkronkan pada revisi **v1.4**, sehingga seluruh prasyarat keputusan bisnis untuk memulai **Fase 2** telah terpenuhi. `OPEN-01` tetap diperlukan sebelum staging/produksi (Fase 5–6).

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
- **Dependensi:** Fase 1 selesai (**PASS**); keputusan `OPEN-02`, `OPEN-03`, dan `OPEN-04` telah ditetapkan (**DECIDED**).
- **Ruang lingkup:**
  1. **Migrasi DB Batch 2 (dengan Composite FK, Ledger Constraints & Inisialisasi Kebijakan `OPEN-02`/`OPEN-03`):** `stock_movements` (`UNIQUE (stock_pool_id, pool_seq)`), `package_breaks` (composite FK ganda ke `stock_pools` produk sama), `purchases`, `purchase_items` (composite FK ke `stock_pools` & opsional `product_units`), `sales`, `sale_items` (composite FK ke `product_units`), `sale_returns`, `sale_return_items` (composite FK ke `sale_returns` & `sale_items`), `web_orders`, `web_order_items` (composite FK ke `product_units` + cost snapshot nullable), `payments` (ledger arus uang `IN`/`OUT`, `PENDING`/`COMPLETED`/`CANCELLED`), `idempotency_records` (sumber kebenaran tunggal), serta nilai awal `store_settings.price_override_policy_mode = 'OWNER_PIN'` dan `store_settings.max_cashier_discount_pct = 5.00` (tanpa mengubah migrasi Batch 1 historis).
  2. **Pengaturan PIN Owner & Policy Engine Override (`OPEN-02` & `OPEN-03`):**
     - `PUT /api/v1/auth/owner-pin` (`OWNER`, verifikasi ulang password aktif → simpan hash Argon2id ke `users.pin_hash` + audit `OWNER_PIN_SET`/`OWNER_PIN_UPDATED`, mengingat bootstrap Tahap 5 menyetel `pin_hash = NULL`).
     - Perluasan `PATCH /api/v1/settings` agar `OWNER` dapat mengubah `maxCashierDiscountPct` (awal `5.00`, dicatat di `audit_logs`).
     - `POST /api/v1/auth/owner-approval` (`POS_ACTIVE`, rate-limited ketat): validasi PIN 6 digit Owner di backend (tolak `409 OWNER_PIN_NOT_SET` bila `pin_hash IS NULL`, tolak `401 INVALID_OWNER_PIN` jika salah), catat audit `OWNER_APPROVAL_GRANTED` / `OWNER_APPROVAL_DENIED`, terbitkan `approvalToken` sekali pakai berumur pendek terikat ke perangkat/kasir/item/harga (konsumsi JTI persisten di PostgreSQL `owner_approval_token_consumptions` lewat migrasi `0002`) tanpa membuat sesi Owner.
     - Validasi diskon & modal server-side pada `POST /pos/cart/validate` dan `POST /pos/sales`: `discount_pct <= maxCashierDiscountPct` (`5%`) **dan** `finalUnitPrice > unitCostEstimate` tanpa approval; `discount_pct > maxCashierDiscountPct` **atau** `finalUnitPrice <= unitCostEstimate` (sama dengan atau di bawah modal) wajib `approvalToken` valid; tanpa jalur bypass diskon tambahan.
  3. **Two-Phase Idempotency Service (`idempotency_records` tunggal):** diterapkan pada seluruh 10 endpoint mutasi stok & arus uang (`POST /pos/sales`, `POST /pos/sales/:id/returns`, `POST /public/web-orders`, `PATCH /web-orders/:id/status` memakai `resource_type = 'WEB_ORDER'`, `POST /inventory/opening-balance`, `POST /inventory/adjustments`, `POST /inventory/package-breaks`, `POST /purchases/:id/receive`, `POST /web-orders/:id/payments`, dan `PATCH /payments/:id/confirm`): penentuan server-side `scope` (method + template operasi) dan `actor_scope` (`user:<UUID>` / `public:web-order`, tanpa IP address), Tx 1 commit klaim (`PROCESSING` + `locked_until`), deteksi `IDEMPOTENCY_KEY_CONFLICT` / `IDEMPOTENCY_IN_PROGRESS`, stale-lease recovery, dan Tx 2 atomic business + `COMPLETED` + response replay (`X-Idempotent-Replayed: true`).
  4. **Modul Inventaris, MWA & Rekonsiliasi:** `OPENING_BALANCE`, `purchases` → `PURCHASE_IN` + MWA, `ADJUSTMENT_IN/OUT`, `package_breaks` atomik, low-stock alerts, daftar belanja otomatis, `POST /api/v1/inventory/reconcile` (mencakup pool baru `last_movement_seq = 0`, deteksi sequence gap `COUNT`/`MIN`/`MAX`/`LAG`, kontinuitas saldo & rantai `avg_cost_before = LAG(avg_cost_after)`, serta reservasi aktif), dan cron rekonsiliasi harian.
  5. **Modul Payments Ledger & Retur (`OPEN-04`):** `IN` payment (single & split), `OUT` refund (partial & full, split refund), pembatalan pembayaran `PENDING` (`CANCELLED`), immutability pembayaran `COMPLETED`, larangan overpayment Website v1 dengan lock `SELECT ... FROM web_orders FOR UPDATE` (`422 PAYMENT_EXCEEDS_ORDER_TOTAL`), pemisahan aturan kalkulasi `payment_status` POS (`paid` → `partially_refunded` / `refunded`) vs Website (`unpaid` | `partially_paid` | `paid` | `partially_refunded` | `refunded`), serta penegakan penuh kebijakan `OPEN-04` (`REVERSAL` hari kalender `Asia/Makassar` sama; retur kemasan maks 2 × 24 jam + struk + `GOOD_RESTOCK`; barang curah/timbang/mudah rusak/kemasan terbuka hanya cacat pembelian + `DAMAGED_NO_RESTOCK`; aturan kesesuaian metode refund tunai/transfer & persetujuan Owner untuk refund tunai atas pembayaran non-tunai).
  6. **Modul POS & Pesanan Website:** delta sync katalog, lookup barcode/QR, `POST /pos/cart/validate`, checkout POS atomik (`FOR UPDATE ORDER BY id ASC`), retur/reversal berotorisasi `OWNER`, serta siklus pesanan website (`baru` → `diproses` reservasi → `siap_diambil` → `selesai` `WEB_ORDER_FULFILL` + penetapan `avg_unit_cost_snapshot` & `line_cost_total` / `dibatalkan` lepas reservasi).
- **Definition of Done (DoD):**
  - Integration tests lulus untuk seluruh skenario kritis:
    - Composite FK menolak `sale_items`, `web_order_items`, `purchase_items`, dan `package_breaks` lintas produk/pool di level PostgreSQL.
    - Uji `OPEN-02` & `OPEN-03`: `PUT /auth/owner-pin` (verifikasi password + Argon2id + audit); `POST /auth/owner-approval` menolak saat `pin_hash IS NULL`, membatasi rate limit percobaan salah, mencatat audit sukses/gagal, dan tidak membuat sesi Owner; konsumsi JTI persisten di PostgreSQL tetap menolak pemakaian ulang setelah restart API, memblokir dua checkout paralel dengan token sama, dan tidak meninggalkan jejak konsumsi saat checkout rollback; checkout POS mengizinkan diskon `<= 5%` **hanya** jika harga akhir `> modal` tanpa approval, serta menolak diskon `> 5%` atau harga `<= modal` (sama dengan maupun di bawah modal) tanpa `approvalToken` valid; perubahan `maxCashierDiscountPct` oleh Owner langsung berlaku pada transaksi berikutnya.
    - Uji `OPEN-04`: `REVERSAL` lolos pada hari kalender `Asia/Makassar` sama dan ditolak lewat pergantian hari WITA; retur barang kemasan lolos `<= 48 jam` dengan `GOOD_RESTOCK` dan ditolak `> 48 jam`; barang cacat `DAMAGED_NO_RESTOCK` tidak menambah `on_hand_qty`; refund tunai untuk pembayaran non-tunai ditolak tanpa persetujuan eksplisit Owner dan tercatat di `payments` + `audit_logs`.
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
- **Dependensi:** Fase 2 selesai + keputusan `OPEN-05` (**DECIDED**: Android 10 / API 29, RAM ≥ 4 GB, Flutter + SQLite + Android Keystore).
- **Ruang lingkup:**
  1. **Bootstrap Flutter Android:** struktur feature-based, generator UUID v4 acak disimpan di **Android Keystore (`flutter_secure_storage`)** (tanpa IMEI/hardware ID), dan SQLite lokal.
  2. **Auth & Enrollment UI:** login akun individual → layar *"Menunggu Persetujuan Owner"* saat `POS_PENDING` dengan cek status & upgrade sesi otomatis saat Owner mengaktifkan perangkat → penanganan `DEVICE_REVOKED`.
  3. **Sinkronisasi & Offline-Ready:** delta sync katalog ke SQLite, indikator status online/offline & waktu sync terakhir, pencarian manual & scan kamera barcode/QR yang memetakan tepat ke `product_unit`.
  4. **Keranjang, Override, Split Payment & Checkout Online:** draft keranjang di SQLite (badge jelas *"Draft Lokal — Belum Tersinkronisasi"*), dukungan kuantitas pecahan, pengajuan harga override + dialog input **PIN 6 digit Owner** langsung di HP kasir (tanpa remote approval di v1), validasi ulang otomatis saat online (`POST /pos/cart/validate`), checkout final online dengan `Idempotency-Key`, input single/split payment (`CASH`, `BANK_TRANSFER`, `QRIS_MANUAL`), dan struk digital.
- **Definition of Done (DoD):**
  - APK terpasang dan teruji pada perangkat Android nyata.
  - Alur enrollment `PENDING -> ACTIVE` dan pemblokiran saat belum disetujui terverifikasi.
  - Scan barcode pabrik & QR internal memilih `product_unit` yang benar; mode offline mengunci checkout final secara tegas.
  - Unit & widget tests Flutter lulus.

---

### Fase 5 — Uji Multi-Perangkat, Resilience & Printer Thermal
- **Dependensi:** Fase 4 selesai + keputusan `OPEN-06` (**DECIDED**: AccessGO oranye Bluetooth & EPPOS hitam/biru kabel/wired, lebar kertas dapat dikonfigurasi 58/80 mm per printer). Pengujian staging Cloud masih menunggu `OPEN-01`; sementara ini pengujian dijalankan pada backend lokal/LAN.
- **Ruang lingkup:**
  1. **Integrasi Printer Thermal ESC/POS:** abstraksi driver modular untuk **AccessGO (Bluetooth SPP)** dan **EPPOS (wired / Android USB Host OTG)**, profil printer tersimpan di SQLite dengan konfigurasi lebar kertas 58 mm / 80 mm per printer, template struk Bahasa Indonesia (waktu WITA) + preview, dan fitur cetak ulang struk.
  2. **Pengujian Kegagalan Printer & Keselamatan Transaksi:** print job (`QUEUED`, `PRINTING`, `SUCCESS`, `FAILED`, `UNKNOWN`) terpisah penuh dari checkout; kegagalan atau terputus di tengah cetak (`UNKNOWN`) tidak membatalkan atau menduplikasi transaksi serta tidak melakukan auto-retry diam-diam.
  3. **Uji Concurrency 5 Perangkat & Network Resilience:** 5 akun kasir & 5 device UUID aktif (serta penolakan perangkat ke-6), simulasi konflik stok terakhir, simulasi putus koneksi/timeout/restart server saat submit checkout (verifikasi replay `X-Idempotent-Replayed: true`), dan isolasi `DEVICE_REVOKED`. Pengujian fisik pada 5 HP Android & 2 printer aktual dicatat terpisah bila hardware belum terhubung.
- **Definition of Done (DoD):**
  - Semua skenario concurrency 5 perangkat, retry idempotency, network resilience, dan device revoke lulus tanpa stok negatif atau transaksi ganda.
  - Abstraksi driver Bluetooth & USB Host, UI manajemen printer, ESC/POS renderer 58/80 mm, dan print job safety lulus unit/widget/integration tests serta APK debug terbangun; keterbatasan uji fisik hardware (AccessGO, EPPOS, 5 HP fisik) & staging Cloud (`OPEN-01`) dilaporkan secara eksplisit.

---

### Fase 6A — Local / Pre-Deployment Completion *(Selesai — v1.8)*
- **Dependensi:** Fase 1–5 selesai; dikerjakan tanpa menetapkan keputusan hosting (`OPEN-01`) atau mengaktifkan penghapusan retensi produksi (`OPEN-07`).
- **Ruang lingkup yang diselesaikan:**
  1. **Modul Laporan & Audit Read-Only (`apps/api` & `apps/web`):** 7 endpoint `/api/v1/reports/*` (sales summary WITA, per produk/unit, per kasir, arus kas `payments`, HPP & laba kotor berbasis historical MWA snapshot, valuasi stok, status rekonsiliasi) + `/api/v1/audit-logs` & `/:id` (read-only), terintegrasi ke halaman Admin Owner `/admin/laporan` (7 tab + grafik data aktual) dan `/admin/audit-log`. Ekspor PDF/XLSX ditunda menunggu `PRD-10`.
  2. **Hardening Keamanan & Monitoring:** CORS eksplisit + `exposedHeaders`, validasi env produksi ketat (menolak secret placeholder, HTTP/localhost CORS, kredensial default `minioadmin`), `ReconciliationScheduler`, serta `GET /api/v1/health/monitoring` (khusus `OWNER`, bebas secret).
  3. **Backup Terenkripsi, Restore Uji & Retention Dry-Run (`infra/backup/`):** `backup-local.mjs`, `restore-local.mjs` (verifikasi SHA-256 + guardrail target disposable + kompatibilitas client PG17/18 ke PG16), `retention-dry-run.mjs` (0 penghapusan, seluruh tabel historis dilindungi), dan uji otomatis penuh pasca-restore (`backup-restore-retention.db-spec.ts`).
  4. **Onboarding Data & Matriks UAT 18 Kriteria:** Template CSV/JSON & checklist onboarding di `docs/onboarding/` (tanpa data toko palsu) serta matriks UAT 18 kriteria di `docs/uat-phase-6a.md`.

### Fase 6B — Production Deployment, Off-Site Backup & Go-Live *(Menunggu Keputusan Owner)*
- **Dependensi:** Keputusan eksplisit Owner untuk `OPEN-01` (hosting/server produksi), `OPEN-07` (retensi & backup off-site final), `PRD-10/11` (ekspor laporan & profil toko resmi), serta uji lapangan pada 5 HP Android fisik dan 2 printer fisik (AccessGO & EPPOS).
- **Ruang lingkup:**
  1. Provisioning infrastruktur produksi + HTTPS/TLS, domain, secret management, dan cron off-site backup.
  2. Migrasi schema bersih di produksi & bootstrap akun Owner pertama via `npm run bootstrap:owner` + pengaturan PIN 6 digit Owner.
  3. Onboarding data toko nyata (profil resmi, master produk/satuan/barcode aktual, stok opname awal tanpa data seed demo).
  4. Uji lapangan perangkat fisik (5 HP kasir + kamera scanner + cetak AccessGO Bluetooth & EPPOS USB OTG) dan tanda tangan persetujuan go-live Owner.

---

## 3. Matriks Pemetaan Keputusan Terbuka vs Fase Terdampak

| ID | Keputusan Terbuka | Fase yang Diblokir | Status |
|---|---|---|---|
| `OPEN-01` | Provider Cloud, hosting, region, domain & anggaran (**DECIDED:** VPS NVMe Jakarta 1 GB RAM Rp40.000/bln Skema A + domain `.my.id` + Caddy HTTPS + backup Google Drive `rclone`; bundle di `infra/deploy/`) | Siap eksekusi Fase 6B di VPS | **DECIDED** |
| `OPEN-02` | Metode persetujuan override harga oleh Owner (PIN 6 digit di POS, Argon2id, tanpa remote approval di v1) | Tidak lagi memblokir (siap untuk Fase 2 & Fase 4) | **DECIDED** |
| `OPEN-03` | Batas toleransi perubahan harga oleh Cashier (maks 5% di `store_settings` hanya jika `> modal`; `<= modal` selalu wajib approval) | Tidak lagi memblokir (selesai di Fase 2) | **DECIDED** |
| `OPEN-04` | Kebijakan retur, reversal & refund POS (`REVERSAL` hari sama WITA, kemasan 2×24 jam + struk, curah/cacat `DAMAGED_NO_RESTOCK`, aturan metode refund) | Tidak lagi memblokir (siap untuk Fase 2 & Fase 3) | **DECIDED** |
| `OPEN-05` | Versi minimum Android & spesifikasi 5 HP kasir (Android 10 / API 29, RAM ≥ 4 GB, Flutter + SQLite + Android Keystore UUID v4) | Tidak lagi memblokir (siap untuk Fase 4) | **DECIDED** |
| `OPEN-06` | Model, konektivitas & lebar kertas printer thermal (**AccessGO oranye Bluetooth** & **EPPOS hitam/biru kabel/wired**, 58/80 mm dapat dikonfigurasi per printer; verifikasi fisik port/lebar kertas saat hardware tersedia) | Tidak lagi memblokir (siap untuk Fase 5) | **DECIDED** |
| `OPEN-07` | Kebijakan penyimpanan & retensi data + backup | Fase 6 (konfigurasi cleanup & backup) | Menunggu Owner |
| `PRD-10/11` | Kebutuhan ekspor PDF/Excel & profil toko resmi (alamat, WA, jam, peta, foto) | Fase 3 (profil toko) & Fase 6 (ekspor laporan) | Menunggu Owner |
