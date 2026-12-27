# Cahaya Maspul

Repository pengembangan sistem operasional toko sembako **Cahaya Maspul**.

## Struktur Repository Saat Ini

```text
.
├── AGENTS.md                   # Entry point aturan AI agent
├── agent.md                    # Panduan engineering, guardrail, dan alur kerja
├── prd.md                      # Product Requirements Document (sumber kebutuhan produk)
├── README.md                   # Ringkasan repository (dokumen ini)
├── .env.example                # Template variabel lingkungan lokal (tanpa secret produksi)
├── .gitignore                  # Aturan ignore root (.env, secret, artefak sementara)
├── apps/
│   └── web/                    # Website pelanggan & admin Vue 3 (dimigrasi dari DesWeb/)
├── docs/                       # Dokumen desain teknis Fase 0 (v1.3, disetujui Owner)
│   ├── business-rules.md
│   ├── erd.md
│   ├── api-specification.md
│   ├── system-architecture.md
│   └── implementation-roadmap.md
└── infra/
    └── docker-compose.yml      # Infrastruktur lokal: PostgreSQL 16 + MinIO (localhost only)
```

> **Status pengembangan:** Saat ini tersedia aplikasi website prototipe frontend-only di `apps/web/`, dokumen desain teknis Fase 0 (`docs/`), dan infrastruktur pengembangan lokal (`infra/docker-compose.yml`). Backend (`apps/api/`), migrasi/skema bisnis PostgreSQL, dan aplikasi mobile POS (`apps/mobile/`) belum dibuat dan akan dikerjakan bertahap sesuai [docs/implementation-roadmap.md](./docs/implementation-roadmap.md).

## Infrastruktur Pengembangan Lokal (PostgreSQL 16 + MinIO)

Prasyarat: Docker Engine dan Docker Compose. Kedua service hanya di-bind ke `127.0.0.1` (localhost) dan menggunakan named volume persisten (`cahaya_maspul_postgres_data` dan `cahaya_maspul_minio_data`).

### 1. Siapkan file `.env`
Salin template konfigurasi lokal di root repository (jangan pernah commit `.env`):

```bash
cp .env.example .env
```

Sesuaikan password lokal pada `.env` bila diperlukan.

### 2. Jalankan PostgreSQL dan MinIO
```bash
docker compose --env-file .env -f infra/docker-compose.yml up -d
```

### 3. Periksa status dan kesehatan service
```bash
docker compose --env-file .env -f infra/docker-compose.yml ps
```

### 4. Mengakses layanan secara lokal
- **PostgreSQL 16:** `127.0.0.1:5432` (atau port sesuai `POSTGRES_PORT` di `.env`)
  ```bash
  docker compose --env-file .env -f infra/docker-compose.yml exec postgres \
    sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
  ```
- **MinIO S3 API:** http://127.0.0.1:9000 (atau sesuai `MINIO_API_PORT`)
- **MinIO Console:** http://127.0.0.1:9001 (atau sesuai `MINIO_CONSOLE_PORT`) — login menggunakan `MINIO_ROOT_USER` dan `MINIO_ROOT_PASSWORD` dari `.env`.

### 5. Menghentikan service
```bash
docker compose --env-file .env -f infra/docker-compose.yml down
```

> **Catatan persistensi:** Gunakan `down` atau `stop` **tanpa flag `-v`** agar data pada named volume PostgreSQL dan MinIO tetap tersimpan saat service dijalankan kembali.

## Menjalankan Website (`apps/web/`)

Prasyarat: Node.js `^22.18.0` atau `>=24.12.0` dan npm.

```bash
cd apps/web
npm install      # bila dependency belum terpasang
npm run dev      # dev server -> http://localhost:5173
npm run build    # build produksi -> apps/web/dist/
npm run preview  # pratinjau hasil build
```

Jika workspace berada di mount FUSE (`/mnt/shared`) dan `npm run` terkena `Permission denied` pada `node_modules/.bin/`, jalankan Vite langsung lewat Node:

```bash
cd apps/web
node node_modules/vite/bin/vite.js
node node_modules/vite/bin/vite.js build
```

Detail fitur website, akun demo admin, dan catatan aset visual tersedia di [apps/web/README.md](./apps/web/README.md) dan [apps/web/ASSET_SOURCES.md](./apps/web/ASSET_SOURCES.md).
