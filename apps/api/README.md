# Cahaya Maspul API (`apps/api`)

Backend REST API untuk sistem operasional toko sembako **Cahaya Maspul**, dibangun dengan **NestJS 12 (Native ESM)**, **TypeScript strict mode**, validasi environment **Zod Standard Schema**, structured JSON logging, **PostgreSQL 16 + Drizzle ORM `0.45.x`**, **MinIO S3-compatible Object Storage**, dan dokumentasi **OpenAPI 3.1.0**.

> **Status (Fase 1, Fase 2 & Fase 6A Pra-Deployment):** Fondasi API + PostgreSQL Batch 1 & Batch 2 + Migrasi Hardening `0002` (`owner_approval_token_consumptions`) + Initial Owner Bootstrap CLI + Auth/JWT/RBAC/Devices + Modul Katalog & MinIO + Engine Inventaris/MWA/Rekonsiliasi + Two-Phase Idempotency + Payments Ledger + POS Checkout/Approval/Retur + Siklus Web Orders + **Modul Laporan Owner (7 endpoint), Read-Only Audit Logs, Owner Health Monitoring, CORS & Production Env Hardening**. Deployment produksi & off-site backup tetap menunggu keputusan Owner (`OPEN-01` & `OPEN-07`).

## Prasyarat

- **Node.js:** `>= 22.12.0` (lingkungan pengembangan saat ini: **Node.js 26**)
- **npm:** `>= 10`
- **Docker Compose:** PostgreSQL 16 & MinIO aktif dari `infra/docker-compose.yml`

## Instalasi Dependency

```bash
cd apps/api
npm install
```

## Setup Environment (`.env`)

Salin contoh konfigurasi lokal (jangan pernah commit `.env`):

```bash
cp .env.example .env
```

Variabel wajib:
- `NODE_ENV`: `development` | `test` | `production` (default: `development`)
- `HOST`: host bind lokal (default: `127.0.0.1`)
- `PORT`: nomor port `1..65535` (default: `3000`)
- `CORS_ORIGINS`: daftar origin `http`/`https` eksplisit dipisahkan koma, tanpa wildcard `*`
- `DATABASE_URL`: connection URI PostgreSQL 16 (`postgresql://...`)
- `JWT_SECRET`: secret acak minimal 32 karakter (tanpa nilai default/hardcoded)
- `JWT_ACCESS_TTL_SECONDS`: masa berlaku JWT access token dalam detik (default `900` = 15 menit)
- `REFRESH_TOKEN_TTL_DAYS`: masa berlaku refresh token `7..14` hari (default `14`)
- `LOGIN_RATE_LIMIT_TTL_SECONDS`: jendela rate limit login dalam detik (default `60`)
- `LOGIN_RATE_LIMIT_MAX`: batas maksimal percobaan login per jendela per IP (default `20`, konservatif untuk jaringan NAT toko)
- `S3_ENDPOINT`: endpoint MinIO S3-compatible (lokal: `http://127.0.0.1:9000`)
- `S3_REGION`: region S3 (default `us-east-1`)
- `S3_ACCESS_KEY` & `S3_SECRET_KEY`: kredensial MinIO (tidak pernah di-log)
- `S3_BUCKET`: nama bucket privat (default `cahaya-maspul-media`)
- `S3_FORCE_PATH_STYLE`: `true` untuk MinIO
- `S3_SIGNED_URL_TTL_SECONDS`: masa berlaku signed URL foto dalam detik (default `900` = 15 menit)
- `RETENTION_IDEMPOTENCY_DAYS`, `RETENTION_REFRESH_TOKENS_DAYS`, `RETENTION_APPROVAL_TOKENS_DAYS`: ambang hari (default `30`, rentang `7..3650`) untuk script `infra/backup/retention-dry-run.mjs` (**dry-run only** sementara `OPEN-07` menunggu keputusan Owner)

Pada `NODE_ENV=production`, validasi startup juga menolak `JWT_SECRET` placeholder, `CORS_ORIGINS` non-HTTPS atau `localhost`/`127.0.0.1`, serta kredensial default `minioadmin`.

Aplikasi gagal saat startup apabila konfigurasi environment wajib tidak valid.

## Database, Migration & Initial Owner Bootstrap

Seluruh perubahan skema wajib melalui file migrasi SQL di `apps/api/drizzle/` (dilarang menggunakan `drizzle-kit push`).

```bash
npm run build            # kompilasi ke dist/
npm run db:migrate       # jalankan migrasi Batch 1 (drizzle.__drizzle_migrations)
npm run db:check         # verifikasi 11 tabel Batch 1, pg_trgm, composite FK, partial unique indexes
npm run bootstrap:owner  # CLI interaktif membuat akun OWNER pertama & singleton store_settings
```

Ketentuan `npm run bootstrap:owner`:
- **Tidak ada endpoint publik registrasi Owner.**
- Password dimasukkan secara interaktif tanpa ditampilkan di terminal dan **ditolak bila dikirim via argumen CLI**.
- Menggunakan transaksi PostgreSQL dengan advisory lock (`pg_advisory_xact_lock`) sehingga aman terhadap eksekusi berulang maupun paralel.
- Menghasilkan `store_settings` singleton (`max_active_pos_devices = 5`, `timezone = 'Asia/Makassar'`, kolom `OPEN-02`/`OPEN-03` tetap `NULL`) dan audit event `OWNER_BOOTSTRAPPED`.

Rollback Batch 1 **hanya diizinkan pada database test/disposable**:

```bash
NODE_ENV=test ALLOW_DESTRUCTIVE_DB_ROLLBACK=true DATABASE_URL=postgresql://.../cahaya_maspul_test npm run db:rollback:batch1
```

## Menjalankan Development Server & Build

```bash
npm run start:dev
npm run build
npm run start:prod
```

> **Catatan mount FUSE (`/mnt/shared`):** Jika `npm run ...` terkena `Permission denied` pada symlink `node_modules/.bin/`, jalankan binary Node langsung:
> - Build: `node node_modules/@nestjs/cli/bin/nest.js build`
> - Start prod: `node dist/main.js`
> - Lint: `node node_modules/eslint/bin/eslint.js "src/**/*.ts" "test/**/*.ts"`
> - Unit test: `node node_modules/vitest/vitest.mjs run`
> - E2E test: `node node_modules/vitest/vitest.mjs run --config vitest.e2e.config.ts`
> - DB + MinIO integration test: `node node_modules/vitest/vitest.mjs run --config vitest.db.config.ts`

## Menjalankan Tests & Lint

```bash
npm run lint      # ESLint (non-mutating)
npm run format    # Prettier
npm test          # Unit tests (Vitest)
npm run test:e2e  # E2E tests (Vitest + Supertest + OpenAPI 3.1 validator)
npm run test:db   # Real PostgreSQL 16 & MinIO integration tests pada database/bucket disposable
```

## Contoh Payload Pembuatan Produk (`POST /api/v1/products`)

Semua `stockPools` awal dibuat atomik dengan saldo `0.000` (`on_hand_qty = 0`, `reserved_qty = 0`, `avg_unit_cost = 0`, `last_movement_seq = 0`).

```json
{
  "sku": "MI-GRG-001",
  "name": "Mi Instan Goreng Original",
  "slug": "mi-instan-goreng-original",
  "categoryId": "00000000-0000-4000-8000-000000000001",
  "description": "Mi instan goreng kemasan standar.",
  "stockMode": "SHARED",
  "isFeatured": true,
  "stockPools": [
    {
      "name": "Stok Utama",
      "baseUnit": "bks",
      "minStockQty": "10.000",
      "targetStockQty": "50.000"
    }
  ],
  "units": [
    {
      "stockPoolIndex": 0,
      "name": "Bungkus Satuan",
      "unitSymbol": "bks",
      "deductionQty": "1.000",
      "sellPrice": 3500,
      "originalPrice": 4000,
      "isDefaultWebUnit": true,
      "isWebVisible": true,
      "codes": [{ "codeType": "FACTORY_BARCODE", "code": "8991234567890" }]
    },
    {
      "stockPoolIndex": 0,
      "name": "Pack Isi 5",
      "unitSymbol": "pack",
      "deductionQty": "5.000",
      "sellPrice": 16500,
      "isDefaultWebUnit": false,
      "isWebVisible": true
    }
  ]
}
```

## Endpoint & Dokumentasi

Asumsi default `HOST=127.0.0.1` dan `PORT=3000`:

- **Health & Monitoring:** `GET /api/v1/health/live`, `GET /api/v1/health/ready` (PostgreSQL + MinIO), `GET /api/v1/health/monitoring` (`OWNER` only)
- **Public:** `GET /api/v1/public/store-profile`, `GET /api/v1/public/categories`, `GET /api/v1/public/products`, `GET /api/v1/public/products/:idOrSlug`, `POST /api/v1/public/web-orders`
- **Auth & Approval:** `POST /api/v1/auth/login`, `GET /api/v1/auth/me`, `POST /api/v1/auth/session/upgrade`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `PUT /api/v1/auth/owner-pin`, `POST /api/v1/auth/owner-approval`
- **Users (Owner):** `GET /api/v1/users`, `POST /api/v1/users`, `PATCH /api/v1/users/:id`
- **Devices (Owner):** `GET /api/v1/devices`, `POST /api/v1/devices/:id/activate`, `POST /api/v1/devices/:id/revoke`
- **Settings (Owner):** `GET /api/v1/settings`, `PATCH /api/v1/settings`
- **Catalog (Owner / POS_ACTIVE read categories):**
  - `GET/POST /api/v1/categories`, `PATCH /api/v1/categories/:id`
  - `GET/POST /api/v1/products`, `PATCH /api/v1/products/:id`
  - `POST/DELETE /api/v1/products/:id/image`
  - `POST /api/v1/products/:id/units`, `PATCH /api/v1/product-units/:unitId`, `GET /api/v1/product-units/:unitId/price-histories`
  - `POST /api/v1/product-units/:unitId/codes`, `PATCH/DELETE /api/v1/product-codes/:codeId`
- **Inventory & Purchases (Owner):** `GET /api/v1/inventory/stock-pools`, `GET /api/v1/inventory/stock-movements`, `POST /api/v1/inventory/opening-balance`, `POST /api/v1/inventory/adjustments`, `POST /api/v1/inventory/package-breaks`, `GET /api/v1/inventory/alerts/low-stock`, `GET /api/v1/inventory/shopping-list`, `POST /api/v1/inventory/reconcile`, `GET/POST /api/v1/purchases`, `POST /api/v1/purchases/:id/receive`
- **POS (`POS_ACTIVE` / `OWNER`):** `GET /api/v1/pos/sync/catalog`, `GET /api/v1/pos/lookup/code/:code`, `POST /api/v1/pos/cart/validate`, `POST /api/v1/pos/sales`, `GET /api/v1/pos/sales`, `GET /api/v1/pos/sales/:id/receipt`, `POST /api/v1/pos/sales/:id/returns` (`OWNER`)
- **Web Orders & Payments (Owner):** `GET /api/v1/web-orders`, `GET /api/v1/web-orders/:id`, `PATCH /api/v1/web-orders/:id/status`, `POST /api/v1/web-orders/:id/payments`, `PATCH /api/v1/payments/:id/confirm`, `PATCH /api/v1/payments/:id/cancel`
- **Reports & Audit Logs (Owner Read-Only — Fase 6A):**
  - `GET /api/v1/reports/sales-summary`, `GET /api/v1/reports/sales-by-product`, `GET /api/v1/reports/sales-by-cashier`, `GET /api/v1/reports/payments-cash-flow`, `GET /api/v1/reports/hpp-gross-profit`, `GET /api/v1/reports/inventory-valuation`, `GET /api/v1/reports/reconciliation-status`
  - `GET /api/v1/audit-logs`, `GET /api/v1/audit-logs/:id`
- **Local Backup, Restore & Retention Dry-Run:** Lihat [`infra/backup/README.md`](../../infra/backup/README.md).
- **Swagger UI (non-production):** `http://127.0.0.1:3000/docs`
- **Raw OpenAPI 3.1.0 JSON (non-production):** `http://127.0.0.1:3000/docs-json`
