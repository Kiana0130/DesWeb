# Cahaya Maspul API (`apps/api`)

Backend REST API untuk sistem operasional toko sembako **Cahaya Maspul**, dibangun dengan **NestJS 12 (Native ESM)**, **TypeScript strict mode**, validasi environment **Zod Standard Schema**, structured JSON logging, dan dokumentasi **OpenAPI 3.1.0**.

> **Status Subtahap 3:** Fondasi bootstrap API saja (konfigurasi env, global prefix `/api/v1`, `ValidationPipe`, `GlobalExceptionFilter`, structured JSON logger, health probes proses, dan OpenAPI 3.1.0). Belum ada koneksi database, migrasi, MinIO, maupun modul bisnis.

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

## Menjalankan Tests & Lint

```bash
npm run lint      # ESLint (non-mutating)
npm run format    # Prettier
npm test          # Unit & integration tests (Vitest)
npm run test:e2e  # E2E tests (Vitest + Supertest + OpenAPI 3.1 validator)
```

## Endpoint & Dokumentasi

Asumsi default `HOST=127.0.0.1` dan `PORT=3000`:

- **Liveness probe:** `GET http://127.0.0.1:3000/api/v1/health/live`
- **Readiness probe:** `GET http://127.0.0.1:3000/api/v1/health/ready`
- **Swagger UI (hanya non-production):** `http://127.0.0.1:3000/docs`
- **Raw OpenAPI 3.1.0 JSON (hanya non-production):** `http://127.0.0.1:3000/docs-json`
