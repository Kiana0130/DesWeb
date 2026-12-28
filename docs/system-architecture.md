# Arsitektur Sistem & Struktur Repository — Cahaya Maspul

> **Versi:** 1.9 (Keputusan Owner `OPEN-01` — VPS NVMe Jakarta 1 GB RAM Skema A + Domain `.my.id` + Caddy Auto-HTTPS)\
> **Status:** Arsitektur sistem & struktur monorepo (Fase 1–6A selesai; `OPEN-01` ditetapkan **DECIDED** dengan bundle deploy di `infra/deploy/`; `OPEN-07` & `PRD-10/11` tetap menunggu Owner)\
> **Acuan:** `prd.md`, `agent.md`, `docs/business-rules.md` (v1.9), `docs/erd.md` (v1.5), `docs/api-specification.md` (v1.8)

---

## 1. Keputusan Struktur Repository (Rekomendasi Engineering)

### 1.1 Struktur yang Direkomendasikan: Monorepo Ringan (Single-Repo, Native Toolchains)

```text
cahaya-maspul/                  # Root repository Git saat ini
├── AGENTS.md                   # Entry point aturan AI agent
├── agent.md                    # Panduan engineering & guardrail
├── prd.md                      # Product Requirements Document
├── README.md                   # Ringkasan monorepo & cara menjalankan tiap app
├── .gitignore                  # Ignore global (env, build artifacts, OS files)
├── apps/
│   ├── web/                    # Vue 3 + Vite + Pinia + Tailwind CSS v4 (migrasi aman dari DesWeb/)
│   ├── api/                    # NestJS + TypeScript REST API (/api/v1) + migrasi PostgreSQL + tests
│   └── mobile/                 # Flutter Android POS + SQLite cache/draft + tests
├── docs/
│   ├── business-rules.md       # Aturan bisnis otoritatif
│   ├── erd.md                  # ERD & skema PostgreSQL
│   ├── api-specification.md    # Kontrak REST API /api/v1
│   ├── system-architecture.md  # Dokumen ini
│   ├── implementation-roadmap.md
│   └── openapi/                # (Fase 1+) Spec OpenAPI 3.1 yang diekspor otomatis dari NestJS
└── infra/
    ├── docker-compose.yml      # (Fase 1+) PostgreSQL 16 + MinIO lokal untuk dev/testing
    ├── scripts/                # Script bootstrap, backup/restore, & verifikasi operasional
    └── deployment/             # Konfigurasi deployment setelah provider Cloud dipilih
```

### 1.2 Alasan Teknis
1. **Satu sumber konteks bagi AI agent & developer:** Seluruh dokumen (`AGENTS.md`, `prd.md`, `docs/`) dan ketiga aplikasi (`web`, `api`, `mobile`) berada dalam satu workspace sehingga perubahan kontrak API dapat diverifikasi lintas kanal dalam satu commit/PR.
2. **Pemisahan tanggung jawab tegas tanpa duplikasi konfigurasi:** Setiap aplikasi memakai toolchain aslinya sendiri (`npm` mandiri di `apps/web` dan `apps/api`; `flutter pub` di `apps/mobile`). Tidak menambahkan meta-tool monorepo berat (Turborepo/Nx) untuk stack poliglot (JS + TS + Dart).
3. **Kontrak tunggal berbasis OpenAPI 3.1:** `apps/api` menjadi penghasil tunggal spesifikasi OpenAPI (`docs/openapi/v1.yaml`) sebagai acuan lintas kanal.
4. **Testing terorganisasi per domain:** Setiap app menyimpan unit/integration/e2e test di dalam foldernya (`apps/api/test`, `apps/web/tests`, `apps/mobile/test`).

### 1.3 Rencana Migrasi Aman Folder `DesWeb/` (TIDAK Dijalankan di Fase 0)

> [!IMPORTANT]
> Pada Fase 0, folder `DesWeb/` **tidak dipindahkan** dan source code tidak diubah. Migrasi hanya dilakukan di awal Fase 1 setelah Owner menyetujui rencana ini.

Langkah migrasi aman nanti:
1. Pastikan `git status` bersih (dokumen Fase 0 dan file konteks sudah di-commit oleh Owner atau dicadangkan).
2. Buat direktori `apps/` lalu pindahkan menggunakan `git mv DesWeb apps/web` agar **seluruh riwayat git (`git log --follow`) dan atribusi `ASSET_SOURCES.md` tetap terjaga**.
3. Pastikan file yang di-ignore (`node_modules/`, `dist/`) tidak ikut ter-commit.
4. Perbarui referensi path di root `README.md`, `AGENTS.md`, dan `agent.md`.
5. Jalankan verifikasi build non-mutating (`npm run build` atau `node node_modules/vite/bin/vite.js build` pada mount FUSE) di `apps/web` untuk memastikan 0 regresi.

---

## 2. Diagram Arsitektur Sistem Menyeluruh

```mermaid
flowchart TB
    subgraph Clients["Kanal Pengguna"]
        WEB_CUST["Website Pelanggan\n(Vue 3 + Tailwind v4)"]
        WEB_ADMIN["Website Admin Owner\n(Vue 3 + Pinia)"]
        POS_APP["Aplikasi POS Android\n(Flutter, UUID Keystore,\nmaks 5 perangkat aktif)"]
        SQLITE[("SQLite Lokal HP\n(Cache Katalog + Draft Keranjang)")]
        PRINTER["Printer Thermal ESC/POS\n(Bluetooth / Wi-Fi, 58/80 mm)"]
    end

    subgraph Edge["Edge & Keamanan Transport"]
        HTTPS["HTTPS / TLS Reverse Proxy\n(Rate Limit + CORS + Security Headers)"]
    end

    subgraph Cloud["Cloud Backend & Penyimpanan"]
        API["Backend API\n(NestJS + TypeScript, /api/v1)"]
        AUTH["Auth, RBAC, Device Guard\n& Two-Phase Idempotency Guard"]
        ENGINE["Domain Services\n(Catalog, Inventory/MWA/Reconcile,\nPOS, Payments Ledger, WebOrders, Reports)"]
        JOBS["Scheduled Jobs\n(Daily Stock Reconciliation,\nToken & Idempotency Cleanup)"]
        PG[("PostgreSQL Cloud\n(Single Source of Truth\n+ Composite FKs)")]
        OBJ[("Cloud Object Storage\n(Foto Produk & Toko)")]
        BACKUP[("Automated Backup Storage\n(Daily Snapshot + WAL/PITR)")]
    end

    WEB_CUST -->|"HTTPS REST"| HTTPS
    WEB_ADMIN -->|"HTTPS REST + Bearer JWT"| HTTPS
    POS_APP -->|"HTTPS REST + Bearer JWT + X-Device-Id"| HTTPS
    POS_APP <-->|"Cache & Draft Lokal"| SQLITE
    POS_APP -.->|"ESC/POS (Opsional, tidak blokir checkout)"| PRINTER

    HTTPS --> API
    API --> AUTH
    AUTH --> ENGINE
    ENGINE <-->|"ACID Tx + Row Locking"| PG
    JOBS <-->|"Read-Only Audit / Cleanup"| PG
    ENGINE <-->|"Upload/Signed URL Foto"| OBJ
    PG -.->|"Scheduled Backup"| BACKUP
```

---

## 3. Arsitektur per Komponen

### 3.1 Backend (`apps/api` — NestJS + TypeScript)
Menggunakan arsitektur **Modular Monolith** (1 unit deployment, batas modul domain tegas — hemat biaya dan mendukung transaksi ACID lintas modul dalam satu koneksi PostgreSQL):

- `bootstrap`: script CLI server-side satu kali (`bootstrap:owner`) untuk pembuatan akun `OWNER` pertama dan inisialisasi `store_settings` secara aman (tanpa endpoint registrasi publik).
- `auth`: login web admin & POS, enrollment otomatis perangkat baru ke `PENDING`, token scoped (`POS_PENDING` vs `POS_ACTIVE`), upgrade sesi, refresh token rotation, logout, pengaturan PIN 6 digit Owner secara aman (`PUT /auth/owner-pin`, Fase 2), dan verifikasi persetujuan override via PIN 6 digit Owner (`POST /auth/owner-approval`, Fase 2, tanpa remote approval di v1).
- `users`: CRUD akun kasir individual oleh Owner, aktivasi/nonaktivasi.
- `devices`: daftar perangkat POS, aktivasi dengan lock kuota `store_settings`, pencabutan (`REVOKED`).
- `settings`: profil toko resmi, kuota perangkat, kebijakan override harga, konfigurasi struk.
- `catalog`: `categories`, `products`, `product_units`, `product_codes` (lookup scan barcode/QR), `price_histories`, upload foto ke Object Storage.
- `inventory`: `stock_pools`, `stock_movements` (atomik + `pool_seq`), `package_breaks`, stock adjustment/opname, low-stock alerts, saran daftar belanja otomatis, kalkulasi MWA, dan layanan **rekonsiliasi ledger stok**.
- `purchases`: pencatatan pembelian & penerimaan barang yang memperbarui stok dan `avg_unit_cost` (MWA).
- `payments`: ledger arus uang tunggal (`IN`/`OUT`, `PENDING`/`COMPLETED`/`CANCELLED`, split payment, partial/full refund, sinkronisasi `payment_status`).
- `pos`: validasi draft keranjang, checkout POS atomik (two-phase idempotency + row locking + MWA snapshot + payments), struk digital, retur/reversal berotorisasi Owner.
- `web-orders`: pesanan publik (`baru`), reservasi (`diproses`), siap ambil (`siap_diambil`), penyelesaian atomik + penetapan cost snapshot (`WEB_ORDER_FULFILL`), pembatalan + lepas reservasi, dan integrasi ledger `payments`.
- `reports`: penjualan harian/rentang, per produk, per kasir, arus kas per metode pembayaran, HPP & laba kotor (menggunakan snapshot konsisten POS & `WEB_ORDER_FULFILL`), valuasi stok.
- `audit`: pencatatan `audit_logs` append-only dan endpoint peninjauan Owner.
- `sync`: endpoint delta sync katalog untuk cache SQLite pada Flutter POS.

**Rekomendasi akses database:** Prisma atau Drizzle ORM dengan dukungan penuh migrasi SQL eksplisit (untuk composite FK, `CHECK` constraints, partial unique index, `pg_trgm`) serta transaksi raw SQL terkontrol untuk `SELECT ... FOR UPDATE` dan query rekonsiliasi.

### 3.2 Website (`apps/web` — Vue 3 + Vue Router + Pinia + Tailwind v4)
- **Pemisahan lapisan:** `src/api/` untuk HTTP client (Bearer token, auto-refresh, mapping error code terstandar), `src/stores/` untuk state UI/cache sementara (bukan otoritas data LocalStorage), dan mempertahankan komponen/design tokens yang sudah berfungsi.
- **Penyesuaian penting dari prototipe lama:**
  - Hapus kredensial demo hardcoded `DEMO_ADMIN`.
  - Seragamkan format tanggal ke `Asia/Makassar` di `src/utils/date.js`.
  - Ambil profil toko resmi dari `GET /api/v1/public/store-profile` (menggantikan data demo `src/data/store.js`).

### 3.3 Mobile POS (`apps/mobile` — Flutter Android)
- **Standar perangkat (`OPEN-05` DECIDED):** Platform **Android** minimum **Android 10 (API 29)**, RAM minimum **4 GB**, maksimal **5 perangkat aktif** mengikuti konfigurasi backend (`store_settings.max_active_pos_devices`), SQLite lokal untuk cache/draft, dan **Android Keystore (`flutter_secure_storage`)** untuk credential & identitas perangkat.
- **Identitas perangkat:** Generate UUID v4 acak pada instalasi pertama, disimpan di **Android Keystore (`flutter_secure_storage`)** bersama token auth. Tidak pernah membaca IMEI/serial/MAC/hardware ID.
- **Alur Enrollment & Offline-Ready:**

```mermaid
flowchart LR
    LOGIN["Cashier Login\n(Akun Individual +\nUUID Perangkat)"]
    STAT{"Status\nPerangkat?"}
    WAIT["Layar Menunggu\nPersetujuan Owner\n(JWT POS_PENDING)"]
    REV["Ditolak\n(403 DEVICE_REVOKED)"]
    ONLINE{"Koneksi Internet\nTersedia?"}
    SYNC["Delta Sync Katalog\n(GET /pos/sync/catalog)"]
    CACHE[("SQLite Local\ncatalog_cache + draft_carts")]
    SCAN["Scan Barcode/QR\natau Cari Manual"]
    DRAFT["Draft Keranjang\n[Badge: Belum Tersinkronisasi]"]
    REVAL["Refresh Harga & Stok\n(POST /pos/cart/validate)"]
    PAY["Checkout Final Online\n(POST /pos/sales + Idempotency-Key)"]
    PRINT["Cetak Struk ESC/POS\n(Opsional, Retry Independen)"]

    LOGIN --> STAT
    STAT -->|"PENDING"| WAIT
    WAIT -->|"Owner Aktifkan +\nUpgrade Sesi"| ONLINE
    STAT -->|"REVOKED"| REV
    STAT -->|"ACTIVE"| ONLINE
    ONLINE -->|"Ya"| SYNC --> CACHE
    ONLINE -->|"Tidak"| CACHE
    CACHE --> SCAN --> DRAFT
    DRAFT -->|"Online"| REVAL --> PAY --> PRINT
    DRAFT -->|"Offline"| BLOCK["Checkout Dinonaktifkan\n(Simpan sebagai Draft Lokal)"]
```

- **Ketahanan printer:** Layanan cetak berjalan setelah server mengonfirmasi checkout (`201 Created` atau replay idempotent). Kegagalan cetak hanya menampilkan opsi *Cetak Ulang Struk* tanpa mengubah status transaksi.

---

## 4. Arsitektur Keamanan, Bootstrap & Autentikasi

1. **Initial Owner Bootstrap (Zero Public Registration):**
   - Tidak ada endpoint registrasi Owner publik.
   - Provisioning akun Owner pertama dijalankan satu kali via CLI server-side (`npm run bootstrap:owner`) di lingkungan terpercaya dengan input interaktif (menolak argumen CLI).
   - Transaksi bootstrap menolak berjalan jika sudah ada baris `users` dengan `role = 'OWNER'`, dan menetapkan `users.pin_hash = NULL` sehingga Owner mengatur PIN persetujuan 6 digit secara aman pasca-login (`PUT /api/v1/auth/owner-pin`).
2. **Password & PIN Persetujuan Owner (`OPEN-02` & `OPEN-03` — DECIDED):**
   - Hashing password akun dan PIN 6 digit khusus `OWNER` menggunakan **Argon2id** (tidak pernah disimpan plaintext atau dicatat di log).
   - Persetujuan override (diskon `> store_settings.max_cashier_discount_pct` [bawaan `5%`] **atau** harga `<= modal`, yaitu sama dengan maupun di bawah modal) selalu dievaluasi dan divalidasi di **backend**; aplikasi POS hanya menjadi antarmuka input PIN 6 digit Owner secara langsung (tanpa remote approval pada v1). Hanya kombinasi `discount_pct <= max_cashier_discount_pct` **dan** `final_unit_price > unit_cost_estimate` yang diizinkan tanpa persetujuan Owner.
   - Validasi PIN menerbitkan `approvalToken` sekali pakai berumur pendek yang terikat pada tindakan/item/harga target — **tidak pernah** membuat sesi login Owner atau menaikkan hak akses perangkat/kasir. Konsumsi `jti` token disimpan secara persisten di PostgreSQL (`owner_approval_token_consumptions`, `PRIMARY KEY (jti)`) dan dieksekusi atomik di dalam transaksi checkout (tahan restart API, multi-instance, dan checkout paralel), dengan cleanup berkala untuk baris kedaluwarsa. Percobaan gagal dibatasi ketat dengan rate limiting (`429 RATE_LIMITED`), dan setiap persetujuan maupun penolakan dicatat di `audit_logs`.
3. **Token JWT Scoped & Refresh Token Rotation:**
   - **Access Token (JWT, 15 menit):** memuat `sub` (userId), `role`, `tokenScope` (`WEB_ADMIN` | `POS_PENDING` | `POS_ACTIVE`), `deviceId` (khusus POS), `jti`.
   - **Pembatasan ketat `POS_PENDING`:** Saat perangkat baru didaftarkan, backend hanya menerbitkan JWT `POS_PENDING` tanpa refresh token operasional; `DeviceGuard` memblokir seluruh `/api/v1/pos/*` (`403 DEVICE_NOT_ACTIVE`) dan hanya mengizinkan `GET /auth/me`, `POST /auth/session/upgrade`, serta `POST /auth/logout`.
   - **Refresh Token (opaque 256-bit, 7–14 hari, hash SHA-256 di DB):** Diterbitkan hanya untuk `WEB_ADMIN` (`HttpOnly; Secure; SameSite=Lax` cookie) dan `POS_ACTIVE` (disimpan di Android Keystore). Mendukung rotasi otomatis dan deteksi reuse (pencabutan seluruh rantai token bila token lama dipakai ulang).
4. **Device Binding POS:** Setiap request POS mengirim `X-Device-Id` (UUID aplikasi) yang dicocokkan dengan klaim JWT dan status `ACTIVE` di database. Pencabutan oleh Owner langsung menginvalidasi seluruh sesi perangkat tersebut.
5. **Two-Phase Idempotency Layer:** Diterapkan sebagai middleware/service tunggal berbasis tabel `idempotency_records` pada seluruh 10 endpoint yang menghasilkan mutasi stok atau arus uang (`POST /pos/sales`, `POST /pos/sales/:id/returns`, `POST /public/web-orders`, `PATCH /web-orders/:id/status`, `POST /inventory/opening-balance`, `POST /inventory/adjustments`, `POST /inventory/package-breaks`, `POST /purchases/:id/receive`, `POST /web-orders/:id/payments`, dan `PATCH /payments/:id/confirm`), memakai pola Tx 1 commit klaim `PROCESSING` + `locked_until` → Tx 2 eksekusi bisnis + `COMPLETED` atomik agar aman pada isolasi `READ COMMITTED` PostgreSQL. `scope` ditentukan stabil oleh backend dari HTTP method + template operasi, sedangkan `actor_scope` ditetapkan backend (`user:<UUID>` untuk request terautentikasi; `public:web-order` untuk pesanan web publik; **tidak pernah** menggunakan input bebas client maupun IP address). Satu operasi bisnis logis memakai satu `Idempotency-Key` UUID v4 yang sama untuk seluruh retry, dan key baru untuk setiap operasi berbeda.
6. **Transport & API Hardening (Fase 6A):**
   - Wajib HTTPS/TLS 1.2+ di produksi; validasi environment Zod (`apps/api/src/config/env.schema.ts`) menolak startup produksi bila `JWT_SECRET` masih placeholder, `CORS_ORIGINS` memakai `http://`/`localhost`/`127.0.0.1`, atau kredensial S3 masih default `minioadmin`.
   - CORS eksplisit dengan `credentials: true`, tanpa wildcard `*`, metode & header dibatasi, serta `exposedHeaders: ['X-Request-Id', 'X-Idempotent-Replayed', 'Retry-After']`.
   - Rate limiting ketat pada `/api/v1/auth/login`, `/api/v1/auth/owner-approval`, dan `POST /api/v1/public/web-orders`.
   - `ValidationPipe` ketat (`whitelist: true, forbidNonWhitelisted: true`), validasi upload foto (MIME + magic bytes + strip EXIF, maks 5 MB), dan error response tanpa stack trace/SQL.

---

## 5. Backup, Recovery, Rekonsiliasi & Observabilitas

### 5.1 Strategi Backup, Restore Lokal & Disaster Recovery
- **Implementasi Fase 6A (Lokal / Pra-Deployment — `infra/backup/`):**
  - `backup-local.mjs`: `pg_dump --format=custom` (password via env `PGPASSWORD`, bukan argumen CLI) + bundle objek MinIO, dienkripsi **AES-256-CBC PBKDF2 (200.000 iterasi)** via `openssl enc` (`BACKUP_ENCRYPTION_KEY`), lengkap dengan manifest SHA-256.
  - `restore-local.mjs`: verifikasi checksum SHA-256 pra-dekripsi, guardrail wajib menolak restore ke database/bucket non-disposable, kompatibilitas restore client PG 17/18 ke server PG 16, serta verifikasi integritas objek MinIO pasca-upload.
  - `retention-dry-run.mjs`: perhitungan kandidat cleanup **mode dry-run (0 baris dihapus)** hanya untuk artefak operasional kedaluwarsa (`idempotency_records`, `refresh_tokens`, `owner_approval_token_consumptions`) berdasarkan ambang konfigurasi `RETENTION_*_DAYS`. Seluruh tabel historis (`sales`, `payments`, `stock_movements`, `price_histories`, `audit_logs`, `web_orders`, `purchases`) tidak pernah disentuh.
  - **Catatan kejujuran:** Backup lokal pada mesin/disk yang sama **bukan** off-site backup produksi. Jadwal off-site backup & aktivasi kebijakan retensi produksi menunggu keputusan Owner **`OPEN-01`** dan **`OPEN-07`**.
- **Target Produksi (Fase 6B, pasca-`OPEN-01` & `OPEN-07`):** RPO ≤ 24 jam (daily backup) atau ≤ 15 menit (WAL/PITR), RTO ≤ 2 jam, ditambah uji restore berkala tiap kuartal pada lingkungan uji.

### 5.2 Rekonsiliasi Ledger Stok & Observabilitas
- **Scheduled Daily Reconciliation Job (`ReconciliationScheduler`):** Berjalan otomatis secara read-only untuk memverifikasi kondisi pool baru (`last_movement_seq = 0`) maupun pool bermutasi (`last_movement_seq > 0`): agregat saldo, deteksi sequence gap (`COUNT(*) = last_movement_seq`, `MIN = 1`, `MAX = last_movement_seq`, `LAG(pool_seq) = pool_seq - 1`), kontinuitas saldo & rantai biaya MWA (`avg_cost_before = LAG(avg_cost_after)`), serta keselarasan reservasi `web_orders` (lihat `docs/erd.md` Bagian 5). Hasil dicatat di `audit_logs` (`STOCK_RECONCILIATION_PASSED` atau `STOCK_RECONCILIATION_MISMATCH`) dan diekspos melalui `/api/v1/reports/reconciliation-status` serta `/api/v1/health/monitoring`.
- **Structured JSON Logging** dengan `request_id`, `actor_id`, `device_id`, durasi, dan masking data sensitif.
- **Health Checks & Monitoring:** `GET /api/v1/health/live` & `GET /api/v1/health/ready` (publik, minimal, tanpa secret), serta `GET /api/v1/health/monitoring` (khusus `OWNER`).

---

## 6. Rekomendasi untuk Keputusan Terbuka Infrastruktur & Perangkat

| ID | Keputusan Terbuka | Opsi & Konsekuensi | Rekomendasi Awal |
|---|---|---|---|
| `OPEN-01` | **Provider Cloud & Hosting** | **DECIDED (v1.9 — Skema A):** VPS NVMe Jakarta (VPS Indonesia, `1 vCPU`, `1 GB RAM`, `20 GB NVMe`, Rp40.000/bulan + Swap 2 GB) menjalankan `Caddy` (auto-HTTPS Let's Encrypt) + `apps/web` static + `apps/api` NestJS + `PostgreSQL 16` + `MinIO` internal dalam Docker Compose (`infra/deploy/docker-compose.prod.yml`), memakai domain `.my.id` (`APP_DOMAIN` & `MEDIA_DOMAIN` untuk `S3_PUBLIC_ENDPOINT`), serta backup harian terenkripsi ke Google Drive via `rclone`. | Konfigurasi & panduan tersedia di `infra/deploy/DEPLOY-GUIDE.md`. |
| `OPEN-05` | **Versi Minimum Android & Spesifikasi HP** | **DECIDED (v1.6):** Platform Android minimum **Android 10 (API 29)**, RAM minimum **4 GB**, maksimal 5 perangkat aktif mengikuti backend, Flutter + SQLite + Android Keystore (`flutter_secure_storage`), identitas UUID v4 acak tanpa IMEI/serial/MAC/hardware ID. | Ditetapkan sebagai baseline Fase 4 (`minSdk = 29`). |
| `OPEN-06` | **Printer Thermal (Model, Koneksi, Lebar Kertas)** | **DECIDED (v1.7):** Menggunakan dua printer eksisting milik Owner tanpa pembelian perangkat baru: **(1) AccessGO (oranye)** via **Bluetooth** (Android Classic Bluetooth SPP/RFCOMM) dan **(2) EPPOS (hitam/biru)** via **kabel/wired** (Android USB Host/OTG untuk interface USB printer). Lebar kertas **58 mm / 80 mm** dan jumlah kolom dikonfigurasi independen per profil printer di POS. Jenis port fisik aktual EPPOS serta lebar kertas fisik kedua unit tidak diasumsikan sebelum diverifikasi pada hardware aktual. | Terimplementasi pada Fase 5 melalui abstraksi driver modular (`PrinterConnection`), profil SQLite, ESC/POS renderer 58/80 mm, dan manajemen print job terpisah dari transaksi (`QUEUED`/`PRINTING`/`SUCCESS`/`FAILED`/`UNKNOWN`). |
