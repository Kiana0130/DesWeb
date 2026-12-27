# Cahaya Maspul API (`apps/api`)

Backend REST API untuk sistem operasional toko sembako **Cahaya Maspul**, dibangun dengan **NestJS 12 (Native ESM)**, **TypeScript strict mode**, validasi environment **Zod Standard Schema**, structured JSON logging, dan dokumentasi **OpenAPI 3.1.0**.

> **Status Subtahap 4:** Fondasi API NestJS 12 + integrasi PostgreSQL 16 (Drizzle ORM `0.45.x`, Drizzle Kit `0.31.x`, `pg`) + migrasi Batch 1 (11 tabel fondasi) + health readiness PostgreSQL. Belum ada bootstrap Owner, Auth/JWT/RBAC, upload MinIO, maupun modul bisnis.

## Prasyarat

- **Node.js:** `>= 22.12.0` (lingkungan pengembangan saat ini: **Node.js 26**)
- **npm:** `>= 10`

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
- `CORS_ORIGINS`: daftar origin `http`/`https` eksplisit dipisahkan koma, tanpa wildcard `*` (contoh: `http://localhost:5173,http://127.0.0.1:5173`)
- `DATABASE_URL`: connection URI PostgreSQL 16 (`postgresql://...`) yang sesuai dengan konfigurasi Docker Compose lokal di `.env` root.

Aplikasi akan gagal saat startup apabila konfigurasi environment tidak valid.

## Menjalankan Development Server

```bash
npm run start:dev
```

Untuk build produksi dan menjalankan hasil build:

```bash
npm run build
npm run start:prod
```

> **Catatan mount FUSE (`/mnt/shared`):** Jika `npm run ...` terkena `Permission denied` pada symlink `node_modules/.bin/`, jalankan binary Node langsung:
> - Build: `node node_modules/@nestjs/cli/bin/nest.js build`
> - Start prod: `node dist/main.js`
> - Lint: `node node_modules/eslint/bin/eslint.js "src/**/*.ts" "test/**/*.ts"`
> - Unit test: `node node_modules/vitest/vitest.mjs run`
> - E2E test: `node node_modules/vitest/vitest.mjs run --config vitest.e2e.config.ts`

## Database & Migration (Drizzle ORM + PostgreSQL 16)

Seluruh perubahan skema wajib melalui file migrasi SQL di `apps/api/drizzle/` (dilarang menggunakan `drizzle-kit push`).

```bash
npm run build         # kompilasi script migrasi ke dist/
npm run db:migrate    # jalankan migrasi yang belum diterapkan (tercatat di drizzle.__drizzle_migrations)
npm run db:check      # verifikasi koneksi, 11 tabel Batch 1, pg_trgm, composite FK, dan partial unique indexes
npm run db:generate   # generate migrasi baru dari perubahan schema Drizzle (untuk batch selanjutnya)
```

Rollback Batch 1 **hanya diizinkan pada database test/disposable** (wajib `NODE_ENV=test`, `ALLOW_DESTRUCTIVE_DB_ROLLBACK=true`, dan nama database mengandung `test` atau `disposable`):

```bash
NODE_ENV=test ALLOW_DESTRUCTIVE_DB_ROLLBACK=true DATABASE_URL=postgresql://.../cahaya_maspul_test npm run db:rollback:batch1
```

## Menjalankan Tests & Lint

```bash
npm run lint      # ESLint (non-mutating)
npm run format    # Prettier
npm test          # Unit & integration tests (Vitest)
npm run test:e2e  # E2E tests (Vitest + Supertest + OpenAPI 3.1 validator)
npm run test:db   # PostgreSQL 16 integration tests pada database disposable (wajib Docker PG aktif)
```

## Endpoint & Dokumentasi

Asumsi default `HOST=127.0.0.1` dan `PORT=3000`:

- **Liveness probe:** `GET http://127.0.0.1:3000/api/v1/health/live`
- **Readiness probe:** `GET http://127.0.0.1:3000/api/v1/health/ready`
- **Swagger UI (hanya non-production):** `http://127.0.0.1:3000/docs`
- **Raw OpenAPI 3.1.0 JSON (hanya non-production):** `http://127.0.0.1:3000/docs-json`
