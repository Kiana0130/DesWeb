# Panduan Deploy Produksi — Cahaya Maspul (Skema A: VPS NVMe 1 GB RAM)

> **Keputusan `OPEN-01` (DECIDED):** VPS NVMe Jakarta (`1 vCPU`, `1 GB RAM`, `20 GB NVMe`, Rp40.000/bulan — VPS Indonesia), seluruh komponen berjalan terisolasi dalam Docker Compose (`Caddy` auto-HTTPS + `apps/web` static + `apps/api` NestJS + `PostgreSQL 16` + `MinIO`), menggunakan domain `.my.id` dan backup harian terenkripsi ke Google Drive (`rclone`, gratis tanpa kartu kredit).

---

## Ringkasan Arsitektur Produksi

```text
Internet (HTTPS 443 / HTTP 80)
  └── Caddy (Auto-SSL Let's Encrypt, 80 MB RAM limit)
        ├── https://<DOMAIN>/         ──► Static Vue 3 (apps/web/dist)
        ├── https://<DOMAIN>/api/v1/* ──► NestJS API (api:3000, 320 MB limit)
        │                                   ├── PostgreSQL 16 (postgres:5432, 300 MB limit)
        │                                   └── MinIO internal (minio:9000, 220 MB limit)
        └── https://media.<DOMAIN>/<bucket>/* (GET/HEAD only, SigV4 signed URL)
                                      ──► MinIO (minio:9000)
```

- **Keamanan jaringan:** Port PostgreSQL (`5432`), MinIO (`9000`/`9001`), dan NestJS (`3000`) **tidak pernah** diekspos ke internet publik.
- **Keamanan RAM 1 GB:** Wajib mengaktifkan Swap 2 GB di NVMe dan melakukan build `apps/web` di laptop lokal sebelum menyalin `dist/` ke VPS.

---

## Langkah 1 — Beli Domain `.my.id` & Atur DNS

1. Beli domain `.my.id` (~Rp15.000–Rp25.000/tahun), misalnya `cahayamaspul.my.id`, langsung di menu **Domain** VPS Indonesia (atau registrar lokal mana pun).
2. Di pengaturan DNS domain, buat **2 DNS A Record** mengarah ke IP publik VPS kamu:

| Type | Name / Host | Value | TTL |
|---|---|---|---|
| `A` | `@` | `<IP_PUBLIK_VPS>` | Auto / 300 |
| `A` | `media` | `<IP_PUBLIK_VPS>` | Auto / 300 |

3. Pastikan propagasi aktif dari laptop:
   ```bash
   dig +short cahayamaspul.my.id
   dig +short media.cahayamaspul.my.id
   ```

---

## Langkah 2 — Persiapan Bersih VPS (`sawitcare-api`)

1. Karena proyek lama `sawitcare-api` sudah tidak dipakai, lakukan **Reinstall OS → Ubuntu 24.04 LTS** di panel VPS Indonesia (atau pastikan seluruh service lama telah dihentikan & dihapus agar tidak berebut RAM 1 GB).
2. Login SSH ke VPS:
   ```bash
   ssh root@<IP_PUBLIK_VPS>
   ```
3. Salin repository Cahaya Maspul ke `/opt/cahaya-maspul` (via `git clone` atau `rsync` dari laptop).
4. Jalankan script setup awal (membuat Swap 2 GB NVMe, mengatur timezone WITA, mengaktifkan UFW 22/80/443, dan memasang Docker + `rclone`):
   ```bash
   cd /opt/cahaya-maspul
   sudo bash infra/deploy/scripts/setup-vps.sh
   ```

---

## Langkah 3 — Build Website Vue (`apps/web`) di Laptop Lokal

Jangan build Vite di dalam VPS 1 GB RAM. Build di laptop lokal dengan URL API produksi (same-origin HTTPS):

```bash
cd apps/web
VITE_API_BASE_URL=https://cahayamaspul.my.id/api/v1 node node_modules/vite/bin/vite.js build
```

Salin folder hasil build `apps/web/dist/` ke VPS:

```bash
rsync -avz --delete apps/web/dist/ root@<IP_PUBLIK_VPS>:/opt/cahaya-maspul/apps/web/dist/
```

---

## Langkah 4 — Siapkan Konfigurasi Produksi `.env.prod` di VPS

Di VPS (`/opt/cahaya-maspul`):

```bash
cp infra/deploy/.env.prod.example infra/deploy/.env.prod
chmod 600 infra/deploy/.env.prod
```

Generate nilai rahasia acak yang kuat:

```bash
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
echo "JWT_SECRET=$(openssl rand -hex 32)"
echo "S3_SECRET_KEY=$(openssl rand -hex 24)"
echo "BACKUP_ENCRYPTION_KEY=$(openssl rand -hex 32)"
```

> [!CAUTION]
> **Simpan salinan `BACKUP_ENCRYPTION_KEY` di tempat aman milik Owner (password manager / catatan terpisah).** Tanpa kunci ini, file backup terenkripsi tidak bisa didekripsi saat pemulihan darurat!

Edit `infra/deploy/.env.prod` menggunakan `nano infra/deploy/.env.prod` dan isi `APP_DOMAIN`, `MEDIA_DOMAIN`, `ACME_EMAIL`, serta seluruh password/secret hasil generate di atas.

---

## Langkah 5 — Jalankan Stack Produksi, Migrasi DB & Bootstrap Owner

1. Build & jalankan seluruh container di VPS:
   ```bash
   cd /opt/cahaya-maspul
   docker compose --env-file infra/deploy/.env.prod -f infra/deploy/docker-compose.prod.yml up -d --build
   ```
2. Pastikan seluruh container berstatus `healthy`:
   ```bash
   docker compose --env-file infra/deploy/.env.prod -f infra/deploy/docker-compose.prod.yml ps
   ```
3. Jalankan migrasi skema PostgreSQL produksi (Batch 1, Batch 2, dan Hardening `0002`):
   ```bash
   docker exec cahaya-maspul-prod-api npm run db:migrate
   docker exec cahaya-maspul-prod-api npm run db:check
   ```
4. Buat akun **OWNER pertama** secara interaktif (tanpa registrasi publik):
   ```bash
   docker exec -it cahaya-maspul-prod-api npm run bootstrap:owner
   ```
5. Verifikasi endpoint HTTPS publik:
   ```bash
   curl -fsS https://cahayamaspul.my.id/api/v1/health/live
   curl -fsS https://cahayamaspul.my.id/api/v1/health/ready
   ```
   *(Pastikan `https://cahayamaspul.my.id/docs` mengembalikan `404` karena Swagger dinonaktifkan otomatis pada `NODE_ENV=production`.)*
6. Buka `https://cahayamaspul.my.id/admin/login`, login dengan akun Owner, lalu:
   - Atur **PIN 6 digit Owner** di menu *Pengaturan* (`PUT /api/v1/auth/owner-pin`).
   - Lengkapi profil toko resmi (`PRD-11`) jika sudah siap.
   - Ikuti checklist onboarding nyata di [`docs/onboarding/ONBOARDING-CHECKLIST.md`](../../docs/onboarding/ONBOARDING-CHECKLIST.md).

---

## Langkah 6 — Setup Backup Harian Terenkripsi ke Google Drive (Gratis)

1. Hubungkan `rclone` ke Google Drive pribadi/toko di VPS:
   ```bash
   rclone config
   # Pilih: n (New remote) -> nama: gdrive -> pilih Google Drive -> ikuti autentikasi browser
   ```
2. Tambahkan baris ini di `infra/deploy/.env.prod`:
   ```env
   RCLONE_REMOTE_DEST=gdrive:cahaya-maspul-backups
   ```
3. Uji jalankan backup sekali secara manual:
   ```bash
   sudo bash /opt/cahaya-maspul/infra/deploy/scripts/backup-prod-cron.sh
   ```
   Pastikan folder terenkripsi (`database.dump.enc`, `minio-data.tar.gz.enc`, `manifest.json`) muncul di Google Drive `cahaya-maspul-backups/`.
4. Daftarkan cron harian jam **02:30 WITA**:
   ```bash
   sudo crontab -e
   # Tambahkan baris:
   30 2 * * * /opt/cahaya-maspul/infra/deploy/scripts/backup-prod-cron.sh >> /var/log/cahaya-maspul-backup.log 2>&1
   ```
   *(Catatan `OPEN-07`: script ini hanya merotasi file arsip backup lokal lama di NVMe 20 GB; **tidak pernah** menghapus baris transaksi, pembayaran, mutasi stok, atau audit log di PostgreSQL.)*

---

## Langkah 7 — Build APK POS Android Mengarah ke Server Produksi

Di laptop lokal (dengan Flutter & Android SDK):

```bash
cd apps/mobile
flutter build apk --release \
  --dart-define=APP_ENV=production \
  --dart-define=API_BASE_URL=https://cahayamaspul.my.id/api/v1
```

Pasang APK hasil build pada 5 HP kasir (Android 10+, RAM ≥ 4 GB), login menggunakan akun `CASHIER` masing-masing, lalu aktifkan perangkat di panel Admin Owner (`https://cahayamaspul.my.id/admin/pengguna-perangkat`).
