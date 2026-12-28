#!/usr/bin/env bash
# ==============================================================================
# Cahaya Maspul — Setup Awal VPS Ubuntu 24.04 LTS (1 vCPU / 1 GB RAM / 20 GB NVMe)
# ==============================================================================
# Jalankan sebagai root (atau via sudo) pada VPS Ubuntu yang bersih:
#   sudo bash infra/deploy/scripts/setup-vps.sh
#
# Script ini bersifat idempotent (aman dijalankan ulang):
# 1. Membuat Swap 2 GB di NVMe (penting untuk stabilitas VPS 1 GB RAM).
# 2. Mengatur zona waktu sistem ke Asia/Makassar (WITA).
# 3. Mengaktifkan firewall UFW (hanya SSH 22, HTTP 80, HTTPS 443).
# 4. Memasang Docker Engine + Docker Compose plugin + openssl + rclone.
# 5. Menyiapkan direktori aplikasi & backup (/opt/cahaya-maspul & /var/backups/cahaya-maspul).

set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Harap jalankan script ini dengan sudo / root." >&2
  exit 1
fi

echo "[1/5] Mengatur zona waktu sistem ke Asia/Makassar (WITA)..."
timedatectl set-timezone Asia/Makassar || true

echo "[2/5] Memeriksa Swap 2 GB pada NVMe..."
if ! swapon --show | grep -q '/swapfile'; then
  if [[ ! -f /swapfile ]]; then
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile
  fi
  swapon /swapfile
  if ! grep -q '^/swapfile ' /etc/fstab; then
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
  sysctl -w vm.swappiness=20
  if ! grep -q '^vm.swappiness=' /etc/sysctl.conf; then
    echo 'vm.swappiness=20' >> /etc/sysctl.conf
  fi
  echo "Swap 2 GB aktif."
else
  echo "Swap sudah aktif."
fi

echo "[3/5] Memasang utilitas dasar (ufw, openssl, curl, ca-certificates, rclone)..."
apt-get update -y
apt-get install -y ca-certificates curl gnupg ufw openssl rclone

echo "[4/5] Memasang Docker Engine & Docker Compose plugin..."
if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  # shellcheck disable=SC1091
  source /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
else
  echo "Docker sudah terpasang: $(docker --version)"
fi

echo "[5/5] Mengonfigurasi Firewall UFW & direktori backup..."
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp comment 'SSH'
ufw allow 80/tcp comment 'HTTP Caddy ACME'
ufw allow 443/tcp comment 'HTTPS Caddy'
ufw allow 443/udp comment 'HTTP/3 Caddy'
ufw --force enable

mkdir -p /opt/cahaya-maspul /var/backups/cahaya-maspul
chmod 700 /var/backups/cahaya-maspul

echo ""
echo "=== Setup VPS selesai! ==="
free -h
ufw status verbose
