# Cahaya Maspul POS — Mobile Android (Flutter)

Aplikasi kasir (Point of Sale) Android untuk operasional harian toko **Cahaya Maspul**. Terintegrasi langsung dengan backend NestJS (`/api/v1`) dan mendukung cache katalog lokal serta draft keranjang offline-ready berbasis SQLite.

## Spesifikasi Perangkat (`OPEN-05` — DECIDED)

| Spesifikasi | Standar |
|---|---|
| Platform | Android |
| Minimum Android | **Android 10 (API 29)** (`minSdk = 29`) |
| RAM Minimum | **4 GB** |
| Jumlah Perangkat Aktif | Maksimal 5 perangkat aktif (dikonfigurasi Owner di backend) |
| Penyimpanan Lokal | SQLite (`sqflite`) untuk cache katalog & draft keranjang |
| Secure Storage | Android Keystore (`flutter_secure_storage`) untuk UUID perangkat & token |

> **Catatan keamanan perangkat:** Identitas perangkat POS menggunakan UUID v4 acak yang dibuat aplikasi dan disimpan di Android Keystore (`encryptedSharedPreferences: true`). Aplikasi **tidak** mengambil IMEI, serial number, MAC address, maupun hardware ID.

## Prasyarat Pengembangan

- Flutter SDK (stable, Dart 3.x)
- Android SDK dengan platform tools & build tools (`minSdk = 29`)
- OpenJDK 17
- Backend `apps/api` berjalan (PostgreSQL 16 + MinIO lokal)

## Instalasi Dependensi

```bash
cd apps/mobile
flutter pub get
```

## Konfigurasi Environment (`--dart-define`)

Aplikasi menerima konfigurasi melalui `--dart-define`:

| Flag | Default | Keterangan |
|---|---|---|
| `APP_ENV` | `development` | `development`, `staging`, atau `production` |
| `API_BASE_URL` | `http://10.0.2.2:3000/api/v1` | Base URL backend API (`/api/v1`) |

### Contoh Menjalankan di Emulator Android (Development)

Emulator Android memetakan `localhost` mesin host ke `10.0.2.2`:

```bash
flutter run --dart-define=APP_ENV=development --dart-define=API_BASE_URL=http://10.0.2.2:3000/api/v1
```

### Contoh Menjalankan di Perangkat Fisik (LAN Lokal)

Ganti `192.168.1.10` dengan alamat IP LAN komputer host tempat backend berjalan (atau ubah langsung di menu **Pengaturan Perangkat** saat mode `development`):

```bash
flutter run --dart-define=APP_ENV=development --dart-define=API_BASE_URL=http://192.168.1.10:3000/api/v1
```

### Contoh Build Production (Wajib HTTPS)

```bash
flutter build apk --release --dart-define=APP_ENV=production --dart-define=API_BASE_URL=https://api.cahayamaspul.example/api/v1
```

> Pada mode `production`, konfigurasi `network_security_config.xml` dan validasi `AppConfig` menolak URL HTTP non-HTTPS.

## Dukungan Printer Thermal (`OPEN-06` — DECIDED)

Aplikasi POS mendukung dua printer thermal eksisting milik Owner yang dapat disimpan bersamaan dan diganti sebagai printer aktif kapan saja tanpa perlu login ulang:

| Printer | Koneksi | Driver Android | Lebar Kertas |
|---|---|---|---|
| **AccessGO (warna oranye)** | Bluetooth | Native Android Classic Bluetooth SPP (RFCOMM) | Dapat dikonfigurasi **58 mm (32 kol)** / **80 mm (48 kol)** |
| **EPPOS (warna hitam/biru)** | Kabel / wired | Native Android USB Host / OTG (`UsbManager`) | Dapat dikonfigurasi **58 mm (32 kol)** / **80 mm (48 kol)** |

> **Catatan keselamatan transaksi:** Print job (`QUEUED`, `PRINTING`, `SUCCESS`, `FAILED`, `UNKNOWN`) dipisahkan sepenuhnya dari transaksi checkout. Kegagalan atau terputusnya printer tidak membatalkan atau menduplikasi penjualan, dan status `UNKNOWN` tidak melakukan auto-retry diam-diam.

## Pengujian LAN & Staging (`OPEN-01`)

Keputusan hosting produksi/staging cloud (`OPEN-01`) masih menunggu Owner. Selama `OPEN-01` belum ditetapkan:
- Jalankan backend lokal (`apps/api`) pada komputer LAN dengan `HOST=0.0.0.0` atau alamat IP LAN.
- Arahkan aplikasi POS Android ke `http://<IP-LAN>:3000/api/v1` melalui `--dart-define=API_BASE_URL=...` atau dialog **Atur Alamat Server (Dev)** pada layar login.
- Setelah `OPEN-01` diputuskan, build rilis/staging wajib menggunakan HTTPS (`APP_ENV=production`).

## Analisis & Pengujian

```bash
# Static analysis
flutter analyze

# Unit & widget tests (SQLite FFI, tidak membutuhkan backend aktif)
flutter test test/unit test/widget

# Integration tests terhadap backend NestJS + PostgreSQL 16 nyata
flutter test test/integration/real_backend_pos_flow_test.dart
flutter test test/integration/five_device_concurrency_test.dart
flutter test test/integration/network_resilience_test.dart
```

## Build APK Debug

```bash
flutter build apk --debug
```

Jika workspace berada pada partisi FUSE/NTFS (mis. `/mnt/shared`) di mana bit executable (`+x`) pada `android/gradlew` tidak aktif, jalankan Gradle wrapper melalui `sh`:

```bash
cd apps/mobile/android
sh ./gradlew assembleDebug
```

Output APK dihasilkan di:

```text
apps/mobile/build/app/outputs/flutter-apk/app-debug.apk
```

## Batasan Versi Saat Ini (Fase 5)

- **Checkout resmi wajib online:** Saat offline, kasir tetap dapat mencari produk dari cache SQLite dan menyusun draft keranjang lokal (`Draft Lokal — Belum Tersinkronisasi`), namun tombol checkout dikunci hingga koneksi kembali online dan keranjang divalidasi ke server.
- **Belum termasuk (Fase 6):** Laporan lanjutan/keuangan Owner, backup/restore otomatis, deployment cloud produksi (`OPEN-01`), dan go-live operasional.
