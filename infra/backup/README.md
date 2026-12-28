# Backup, Restore & Retention Dry-Run Lokal — Cahaya Maspul (Fase 6A)

> **Catatan Status Keputusan Terbuka:**
> - **`OPEN-01` (Hosting/Cloud):** Masih **PENDING**. Skrip di direktori ini ditujukan untuk verifikasi backup/restore lokal yang portable; belum menggunakan layanan off-site cloud produksi.
> - **`OPEN-07` (Kebijakan Retensi):** Masih **PENDING**. Skrip retensi berjalan **hanya dalam mode DRY-RUN** (read-only, 0 baris dihapus) dan tidak pernah menyentuh data historis transaksi/pembayaran/mutasi stok/audit log.

## 1. Backup Terenkripsi Lokal (`backup-local.mjs`)

- Menggunakan `pg_dump --format=custom --no-owner --no-acl` dengan kata sandi melalui env `PGPASSWORD` (tidak pernah lewat argumen CLI).
- Mengenkripsi dump database dan bundel objek MinIO menggunakan OpenSSL `aes-256-cbc` + `pbkdf2` (`200000` iterasi) dengan passphrase dari `BACKUP_ENCRYPTION_KEY`.
- Kunci enkripsi **tidak pernah disimpan** di dalam direktori backup.
- Menghitung SHA-256 checksum dan menyimpannya bersama jumlah migrasi & jumlah baris di `manifest.json`.

```bash
BACKUP_ENCRYPTION_KEY="<simpan-terpisah-min-16-karakter>" \
BACKUP_OUTPUT_DIR="/tmp/cm-backup-$(date +%Y%m%d-%H%M%S)" \
DATABASE_URL="postgresql://user:pass@127.0.0.1:5432/cahaya_maspul_dev" \
S3_ENDPOINT="http://127.0.0.1:9000" \
S3_ACCESS_KEY="..." \
S3_SECRET_KEY="..." \
S3_BUCKET="cahaya-maspul-media" \
node infra/backup/backup-local.mjs
```

> **Peringatan Penting:** Backup ke MinIO lokal pada disk fisik yang sama **bukan** off-site backup produksi. Simpan salinan terenkripsi dan kunci enkripsi pada media terpisah hingga keputusan `OPEN-01` & `OPEN-07` ditetapkan.

## 2. Restore & Verifikasi ke Environment Disposable (`restore-local.mjs`)

Skrip restore memiliki pengaman mutlak: **menolak** restore apabila nama database target atau bucket MinIO target tidak memuat kata `test`, `disposable`, atau `restore` (mencegah penimpaan tidak sengaja terhadap database utama/produksi).

```bash
BACKUP_ENCRYPTION_KEY="<kunci-enkripsi-terpisah>" \
BACKUP_DIR="/tmp/cm-backup-..." \
TARGET_DATABASE_URL="postgresql://user:pass@127.0.0.1:5432/cahaya_maspul_restore_test" \
S3_ENDPOINT="http://127.0.0.1:9000" \
S3_ACCESS_KEY="..." \
S3_SECRET_KEY="..." \
TARGET_S3_BUCKET="cahaya-maspul-restore-test" \
node infra/backup/restore-local.mjs
```

Setelah restore selesai, verifikasi dilakukan secara otomatis pada `apps/api/test/backup-restore-retention.db-spec.ts` (cek skema/FK, paritas 10 tabel operasional + foto MinIO SHA-256, dan `ReconciliationService.reconcile()` = `PASSED`).

## 3. Laporan Kandidat Retensi Dry-Run (`retention-dry-run.mjs`)

```bash
DATABASE_URL="postgresql://user:pass@127.0.0.1:5432/cahaya_maspul_dev" \
RETENTION_IDEMPOTENCY_DAYS=30 \
RETENTION_REFRESH_TOKENS_DAYS=30 \
RETENTION_APPROVAL_TOKENS_DAYS=30 \
node infra/backup/retention-dry-run.mjs
```

Hanya melaporkan jumlah kandidat kedaluwarsa (`idempotency_records`, `refresh_tokens`, `owner_approval_token_consumptions`) tanpa menghapus satu baris pun. Data operasional historis (`sales`, `payments`, `stock_movements`, `price_histories`, `audit_logs`, `web_orders`, `purchases`) selalu terlindungi.
