# Cahaya Maspul

Repository pengembangan sistem operasional toko sembako **Cahaya Maspul**.

## Struktur Repository Saat Ini

```text
.
├── AGENTS.md           # Entry point aturan AI agent
├── agent.md            # Panduan engineering, guardrail, dan alur kerja
├── prd.md              # Product Requirements Document (sumber kebutuhan produk)
├── README.md           # Ringkasan repository (dokumen ini)
├── apps/
│   └── web/            # Website pelanggan & admin Vue 3 (dimigrasi dari DesWeb/)
└── docs/               # Dokumen desain teknis Fase 0 (v1.3, disetujui Owner)
    ├── business-rules.md
    ├── erd.md
    ├── api-specification.md
    ├── system-architecture.md
    └── implementation-roadmap.md
```

> **Status pengembangan:** Saat ini hanya aplikasi website prototipe frontend-only di `apps/web/` dan dokumen desain teknis Fase 0 (`docs/`) yang tersedia. Backend (`apps/api/`), database PostgreSQL, infrastruktur (`infra/`), dan aplikasi mobile POS (`apps/mobile/`) belum dibuat dan akan dikerjakan bertahap sesuai [docs/implementation-roadmap.md](./docs/implementation-roadmap.md).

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
