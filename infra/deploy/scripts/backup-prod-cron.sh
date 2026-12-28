#!/usr/bin/env bash
# ==============================================================================
# Cahaya Maspul — Backup Harian Terenkripsi Produksi + Sync Off-Site (rclone)
# ==============================================================================
# Menjalankan:
# 1. `pg_dump --format=custom` langsung di dalam container PostgreSQL 16.
# 2. Arsip data bucket MinIO dari volume container MinIO.
# 3. Enkripsi AES-256-CBC PBKDF2 (200.000 iterasi) memakai BACKUP_ENCRYPTION_KEY
#    dari `infra/deploy/.env.prod` (kunci TIDAK pernah ditulis ke direktori backup).
# 4. Pembuatan manifest SHA-256 untuk verifikasi integritas sebelum restore.
# 5. Jika `RCLONE_REMOTE_DEST` diisi (mis. `gdrive:cahaya-maspul-backups`),
#    menyalin folder backup terenkripsi ke Google Drive sebagai backup off-site.
# 6. Menjaga ruang disk NVMe 20 GB dengan hanya menyimpan 14 hari backup lokal
#    terbaru (TIDAK PERNAH menghapus baris data di database PostgreSQL!).
#
# Contoh jadwal cron (jalankan tiap jam 02:30 WITA):
#   30 2 * * * /opt/cahaya-maspul/infra/deploy/scripts/backup-prod-cron.sh >> /var/log/cahaya-maspul-backup.log 2>&1

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../../.." && pwd)"
ENV_FILE="${ENV_FILE:-${REPO_ROOT}/infra/deploy/.env.prod}"
BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/cahaya-maspul}"
LOCAL_KEEP_DAYS="${LOCAL_KEEP_DAYS:-14}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "[ERROR] File ${ENV_FILE} tidak ditemukan." >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

if [[ -z "${BACKUP_ENCRYPTION_KEY:-}" || "${#BACKUP_ENCRYPTION_KEY}" -lt 16 ]]; then
  echo "[ERROR] BACKUP_ENCRYPTION_KEY wajib diisi minimal 16 karakter di ${ENV_FILE}." >&2
  exit 1
fi

STAMP="$(date +%Y-%m-%d_%H%M%S)"
TARGET_DIR="${BACKUP_ROOT}/${STAMP}"
mkdir -p "${TARGET_DIR}"
chmod 700 "${TARGET_DIR}"

echo "[$(date -Is)] Memulai backup terenkripsi Cahaya Maspul -> ${TARGET_DIR}"

# 1. Dump PostgreSQL 16 (format custom) langsung dari container PG16 -> enkripsi
RAW_DB="${TARGET_DIR}/database.dump.tmp"
ENC_DB="${TARGET_DIR}/database.dump.enc"
trap 'rm -f "${RAW_DB}" "${TARGET_DIR}/minio-data.tar.gz.tmp"' EXIT

docker exec -e PGPASSWORD="${POSTGRES_PASSWORD}" cahaya-maspul-prod-postgres \
  pg_dump --format=custom --no-owner --no-acl -U "${POSTGRES_USER}" "${POSTGRES_DB}" \
  > "${RAW_DB}"

openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
  -in "${RAW_DB}" -out "${ENC_DB}" -pass env:BACKUP_ENCRYPTION_KEY
rm -f "${RAW_DB}"
DB_SHA256="$(sha256sum "${ENC_DB}" | awk '{print $1}')"

# 2. Arsip direktori bucket MinIO (foto produk) -> enkripsi
RAW_MINIO="${TARGET_DIR}/minio-data.tar.gz.tmp"
ENC_MINIO="${TARGET_DIR}/minio-data.tar.gz.enc"

docker exec cahaya-maspul-prod-minio \
  tar -czf - -C /data "${S3_BUCKET:-cahaya-maspul-media}" 2>/dev/null > "${RAW_MINIO}" || true

if [[ -s "${RAW_MINIO}" ]]; then
  openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
    -in "${RAW_MINIO}" -out "${ENC_MINIO}" -pass env:BACKUP_ENCRYPTION_KEY
  rm -f "${RAW_MINIO}"
  MINIO_SHA256="$(sha256sum "${ENC_MINIO}" | awk '{print $1}')"
else
  rm -f "${RAW_MINIO}"
  MINIO_SHA256="empty"
fi

# 3. Manifest SHA-256 (tanpa secret / tanpa encryption key)
cat > "${TARGET_DIR}/manifest.json" <<EOF
{
  "timestamp": "$(date -Is)",
  "timezone": "Asia/Makassar",
  "encryption": {
    "algorithm": "aes-256-cbc",
    "kdf": "pbkdf2",
    "iterations": 200000,
    "keyStoredInBackup": false
  },
  "database": {
    "file": "database.dump.enc",
    "sha256": "${DB_SHA256}"
  },
  "storage": {
    "bucket": "${S3_BUCKET:-cahaya-maspul-media}",
    "file": "minio-data.tar.gz.enc",
    "sha256": "${MINIO_SHA256}"
  }
}
EOF

# 4. Salin ke Off-Site Storage (Google Drive via rclone) jika dikonfigurasi
if [[ -n "${RCLONE_REMOTE_DEST:-}" ]]; then
  echo "[$(date -Is)] Menyalin backup terenkripsi ke off-site: ${RCLONE_REMOTE_DEST}/${STAMP}"
  rclone copy "${TARGET_DIR}" "${RCLONE_REMOTE_DEST}/${STAMP}" --transfers 2
  echo "[$(date -Is)] Sinkronisasi off-site selesai."
else
  echo "[WARN] RCLONE_REMOTE_DEST belum diisi; backup baru tersimpan lokal di ${TARGET_DIR}."
fi

# 5. Rotasi file backup lokal di NVMe VPS (TIDAK menyentuh data database)
find "${BACKUP_ROOT}" -mindepth 1 -maxdepth 1 -type d -mtime +"${LOCAL_KEEP_DAYS}" -exec rm -rf {} +

echo "[$(date -Is)] Backup selesai. DB SHA-256=${DB_SHA256}"
