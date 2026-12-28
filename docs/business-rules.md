# Business Rules — Cahaya Maspul

> **Versi:** 1.9 (Keputusan Owner `OPEN-01` — VPS NVMe Jakarta 1 GB RAM Skema A + Domain `.my.id` + Off-Site Backup Google Drive)\
> **Status:** `OPEN-01`, `OPEN-02`, `OPEN-03`, `OPEN-04`, `OPEN-05`, dan `OPEN-06` telah ditetapkan (**DECIDED**); `OPEN-07` (kebijakan penghapusan/retensi data otomatis) dan `PRD-10/11` masih menunggu keputusan Owner\
> **Sumber acuan:** `prd.md`, `agent.md`, keputusan Owner Fase 0–6B, revisi v1.1–v1.8, dan ketetapan `OPEN-01`\
> **Bahasa & lokal:** Bahasa Indonesia, mata uang IDR tanpa desimal untuk nominal transaksi, zona waktu operasional **`Asia/Makassar` (WITA, UTC+8)**.

Dokumen ini mendefinisikan aturan bisnis otoritatif untuk seluruh kanal Cahaya Maspul (Website Pelanggan, Website Admin, dan Aplikasi POS Android). Seluruh aturan kritis **wajib ditegakkan di backend (server-side)**; validasi frontend/mobile hanya berfungsi sebagai bantu UX.

---

## 1. Prinsip Umum & Sumber Kebenaran

1. **Cloud sebagai Single Source of Truth:** PostgreSQL Cloud adalah satu-satunya sumber kebenaran untuk produk, satuan, kode, harga, stok, transaksi POS, pesanan website, pengguna, perangkat, pembayaran, dan audit log.
2. **Satu Toko (Single-Store Baseline):** Seluruh stok, transaksi, dan pesanan berlaku untuk satu lokasi Toko Cahaya Maspul. Multi-cabang berada di luar lingkup versi pertama.
3. **Immutability Operasional:** Transaksi selesai, riwayat harga, mutasi stok, pembayaran selesai (`COMPLETED`), dan audit log tidak boleh dihapus permanen atau diubah diam-diam. Koreksi dilakukan melalui entri penyeimbang (retur, reversal, refund `OUT`, atau stock adjustment) yang tercatat.
4. **Anti Floating-Point untuk Uang:** Nominal transaksi Rupiah disimpan sebagai bilangan bulat (`BIGINT`). Nilai rata-rata modal per satuan dasar disimpan sebagai desimal presisi tetap (`NUMERIC(16,4)`), bukan `FLOAT`/`DOUBLE`.
5. **Data Demo ≠ Data Produksi:** Data seed (`DesWeb/src/data/`) dan LocalStorage lama tidak boleh diimpor otomatis sebagai data produksi tanpa verifikasi Owner dan stok opname awal.

---

## 2. Pengguna, Bootstrap Owner, Role, dan Pendaftaran Perangkat

### 2.1 Initial Owner Bootstrap (Tanpa Registrasi Owner Publik)
1. **Dilarang menyediakan registrasi Owner publik:** Tidak ada endpoint publik untuk membuat akun `OWNER` (tidak ada `/auth/register`).
2. **Bootstrap satu kali yang aman (server-side CLI):** Akun `OWNER` pertama dibuat hanya melalui perintah bootstrap khusus di server (`bootstrap:owner`) saat provisioning awal.
3. **Idempotent & anti-duplikasi:** Script bootstrap mengunci tabel konfigurasi dalam transaksi database dan memeriksa apakah akun ber-role `OWNER` sudah ada. Jika sudah ada, proses berhenti aman tanpa menimpa akun atau membuat Owner kedua.
4. **Kredensial aman & PIN approval:** Password Owner tidak pernah di-hardcode di source code, Git, atau file migrasi SQL. Password diberikan lewat prompt interaktif (tanpa argumen CLI) saat bootstrap, di-hash memakai **Argon2id**, dan dicatat pada `audit_logs` (`OWNER_BOOTSTRAPPED`). Sesuai implementasi Tahap 5, proses bootstrap menetapkan **`users.pin_hash = NULL`** — PIN persetujuan 6 digit **tidak** dibuat otomatis saat bootstrap dan wajib diatur secara aman oleh Owner setelah login (lihat Bagian 4.2).
5. Proses bootstrap juga memastikan baris tunggal `store_settings` tersedia (`max_active_pos_devices = 5`, `timezone = 'Asia/Makassar'`).

### 2.2 Aturan Akun & Role (RBAC Server-Side)
- **Role sistem:** `OWNER` dan `CASHIER` (pelanggan website bersifat publik/tanpa akun pada versi pertama).
- **Akun individual:** Setiap anggota keluarga yang bertugas sebagai kasir memiliki akun `CASHIER` masing-masing agar seluruh transaksi, override harga, dan mutasi dapat diaudit per individu.
- **Pemisahan wewenang:**
  - `OWNER`: akses penuh ke seluruh modul (master produk/satuan/kode, harga baku, stok & pembelian, konfirmasi/status pesanan website, pencatatan/verifikasi pembayaran pesanan web, akun & perangkat, persetujuan override/retur, pengaturan toko, rekonsiliasi stok, laporan lengkap, audit log).
  - `CASHIER`: akses terbatas operasional kasir pada perangkat `ACTIVE` (login, scan/cari produk, lihat harga & ketersediaan, buat keranjang, ajukan/terapkan override harga sesuai kebijakan, checkout POS online, catat pembayaran POS, cetak/cetak ulang struk sesuai batas akses).
  - `CASHIER` **dilarang** mengubah harga baku, CRUD produk/satuan/kode, mengubah stok langsung, mencatat pembelian, mengelola akun/perangkat, memproses pesanan website, menyetujui retur/reversal transaksi selesai, atau mengakses laporan keuangan/laba lengkap.

| Domain / Aksi | OWNER | CASHIER | Pelanggan (Publik) |
|---|:---:|:---:|:---:|
| Lihat katalog publik & ketersediaan | Ya | Ya | Ya |
| Buat pesanan website (ambil di toko) | Ya | Tidak | Ya |
| Login awal POS & daftarkan perangkat `PENDING` | Ya | Ya | Tidak |
| Cek status persetujuan perangkat sendiri (`GET /auth/me`) | Ya | Ya (terbatas saat `PENDING`) | Tidak |
| Sinkron katalog POS, scan, checkout & pembayaran POS | Ya (device `ACTIVE`) | Ya (device `ACTIVE`) | Tidak |
| Override harga per baris transaksi (dalam kebijakan) | Ya | Ya (device `ACTIVE`) | Tidak |
| Override harga sama dengan/di bawah modal (`<= modal`) atau di luar batas diskon | Ya | Hanya dengan persetujuan `OWNER` | Tidak |
| Cetak ulang struk transaksi sendiri | Ya | Ya | Tidak |
| Cetak ulang struk seluruh transaksi | Ya | Tidak | Tidak |
| Retur / reversal transaksi selesai & refund keluar (`OUT`) | Ya | Tidak (hanya `OWNER`) | Tidak |
| CRUD kategori, produk, satuan, kode barcode/QR | Ya | Tidak | Tidak |
| Ubah harga baku (`sell_price`, `original_price`) | Ya | Tidak | Tidak |
| Barang masuk (`purchases`), adjustment, opname, pecah kemasan, rekonsiliasi | Ya | Tidak | Tidak |
| Kelola pesanan website (ubah `order_status` & kelola `payments`) | Ya | Tidak | Tidak |
| Kelola akun `CASHIER`, aktivasi/cabut perangkat, ubah kuota perangkat | Ya | Tidak | Tidak |
| Laporan penjualan, laba kotor, stok menipis, audit log | Ya | Tidak | Tidak |

### 2.3 Identitas Perangkat & Alur Enrollment HP Baru
1. **Identitas perangkat berbasis UUID acak aplikasi:** Aplikasi Flutter POS menghasilkan `device_identifier` berupa **UUID v4 acak** saat instalasi pertama dan menyimpannya di **Android Keystore (`flutter_secure_storage`)**. Sistem **tidak boleh** membaca atau menyimpan IMEI, Android ID, MAC address, atau hardware ID. *(Jika aplikasi dihapus/reset storage, HP akan membuat UUID baru; Owner cukup mencabut perangkat lama dan mengaktifkan yang baru.)*
2. **Kuota perangkat aktif:** Batas awal perangkat POS berstatus `ACTIVE` adalah **5 perangkat** (`store_settings.max_active_pos_devices = 5`). `OWNER` dapat menaikkan atau menurunkan batas ini (minimal `1`, tidak boleh lebih kecil dari jumlah perangkat `ACTIVE` saat ini sebelum mencabut kelebihan perangkat).
3. **Alur pendaftaran & aktivasi HP baru:**
   1. Cashier (atau Owner) login dari aplikasi POS memakai akun individual (`username` + `password`) sambil mengirim `device_identifier` (UUID acak aplikasi), `device_name`, `os_version`, dan `app_version`.
   2. Backend memverifikasi kredensial dan status `user.is_active = true`.
   3. Jika `device_identifier` **belum terdaftar**, backend mendaftarkan perangkat baru dengan status **`PENDING`** (`registered_by = user.id`) dan mencatatnya di `audit_logs` (`DEVICE_ENROLLED_PENDING`).
   4. **Pembatasan akses saat `PENDING`:** Backend menerbitkan **token sesi terbatas (`tokenScope = POS_PENDING`)** tanpa izin operasional POS. Selama berstatus `PENDING`, perangkat **hanya boleh** memanggil `GET /api/v1/auth/me` (cek status persetujuan), `POST /api/v1/auth/session/upgrade` (meningkatkan sesi setelah disetujui), dan `POST /api/v1/auth/logout`. Seluruh endpoint `/api/v1/pos/*` (sync katalog, lookup barcode, validasi keranjang, checkout, riwayat) **ditolak dengan `403 DEVICE_NOT_ACTIVE`**.
   5. Owner membuka Website Admin, meninjau detail perangkat `PENDING` (nama perangkat, pendaftar, waktu), lalu menekan **Aktifkan** (`POST /api/v1/devices/:id/activate`). Backend mengunci baris singleton `store_settings FOR UPDATE`, memverifikasi `activeCount < max_active_pos_devices`, mengubah status ke **`ACTIVE`**, dan mencatat di `audit_logs`.
   6. Setelah status menjadi `ACTIVE`, aplikasi POS mendeteksi perubahan lewat pengecekan status, menukar sesi menjadi token penuh (`tokenScope = POS_ACTIVE` + refresh token terikat perangkat), lalu menjalankan sinkronisasi katalog awal.
4. **Pencabutan perangkat (`REVOKED`):** Jika perangkat dicabut Owner, seluruh `refresh_tokens` perangkat dicabut seketika dan setiap request berikutnya (termasuk login ulang dari `device_identifier` tersebut) ditolak dengan `403 DEVICE_REVOKED`.

```mermaid
sequenceDiagram
    autonumber
    participant POS as "HP POS Baru (Flutter)"
    participant API as "NestJS API"
    participant DB as "PostgreSQL Cloud"
    participant WEB as "Website Admin (Owner)"

    POS->>POS: Generate UUID v4 acak -> simpan di Android Keystore
    POS->>API: POST /auth/login (username, password, clientType=POS, deviceIdentifier)
    API->>DB: Verifikasi user (Argon2id) & cek devices(deviceIdentifier)
    API->>DB: Device baru -> INSERT devices (status=PENDING) + audit_logs
    API-->>POS: 200 OK (JWT terbatas: tokenScope=POS_PENDING, device.status=PENDING)
    Note over POS,API: Semua akses /api/v1/pos/* ditolak 403 DEVICE_NOT_ACTIVE

    WEB->>API: POST /devices/:id/activate (Role: OWNER)
    API->>DB: BEGIN + SELECT store_settings FOR UPDATE + cek kuota aktif
    API->>DB: UPDATE devices SET status=ACTIVE + audit_logs + COMMIT
    API-->>WEB: 200 OK (device ACTIVE)

    POS->>API: GET /auth/me (JWT POS_PENDING)
    API-->>POS: 200 OK (device.status=ACTIVE)
    POS->>API: POST /auth/session/upgrade
    API->>DB: Terbitkan JWT penuh (POS_ACTIVE) + refresh_token terikat device
    API-->>POS: 200 OK (akses penuh POS aktif -> mulai sync katalog)
```

---

## 3. Produk, Multi-Satuan, dan Kode Identifikasi

1. **Hierarki & integritas produk:** `Category (1) -> (N) Product (1) -> (N) StockPool` dan `Product (1) -> (N) ProductUnit (1) -> (N) ProductCode`. Setiap `product_unit` **wajib** terhubung ke `stock_pool` milik `product` yang sama (ditegakkan dengan composite foreign key PostgreSQL).
2. **Immutability relasi satuan historis:** Setelah sebuah `product_unit` dipakai dalam `sale_items`, `web_order_items`, atau `purchase_items`, kombinasi `(product_id, stock_pool_id)` pada unit tersebut tidak boleh dipindahkan ke produk/pool lain. Untuk memindahkan satuan ke pool baru, Owner menonaktifkan unit lama dan membuat `product_unit` baru.
3. **Multi-satuan jual:** Satu produk dapat dijual dalam berbagai satuan sekaligus (mis. eceran/pcs, pack isi 5, karton isi 40, kg, 500 gram, liter, dll.).
4. **Pemetaan kode langsung ke satuan:**
   - Setiap kode (`FACTORY_BARCODE` atau `INTERNAL_QR`) terikat pada satu `product_unit_id` tertentu, **bukan** sekadar `product_id`.
   - Kode yang berstatus `is_active = true` harus **unik secara global** di seluruh toko.
   - Satu `product_unit` boleh memiliki lebih dari satu kode aktif (mis. barcode pabrik utama + QR internal toko).
   - Produk atau satuan yang belum memiliki kode tetap wajib dapat dicari secara manual (nama, SKU, kategori).
5. **Kuantitas pecahan:**
   - Setiap `product_unit` memiliki flag `allow_fractional_qty` (`true` untuk produk timbang/curah, `false` untuk produk kemasan diskrit).
   - Presisi kuantitas maksimum 3 angka desimal (`NUMERIC(14,3)`). Jika `allow_fractional_qty = false`, input desimal ditolak oleh server (`422 FRACTIONAL_QTY_NOT_ALLOWED`).

---

## 4. Aturan Harga & Override

### 4.1 Harga Baku
- Harga baku (`sell_price`, dan opsional `original_price` untuk tampilan harga coret/promo di website) disimpan pada `product_units`.
- Hanya `OWNER` yang dapat mengubah harga baku.
- Setiap perubahan harga baku otomatis mencatat baris baru pada `price_histories` dan `audit_logs` (harga lama, harga baru, alasan, aktor, waktu).
- Perubahan harga baku tidak pernah mengubah riwayat transaksi (`sale_items`) maupun pesanan website (`web_order_items`) yang sudah tercatat.

### 4.2 Harga Khusus / Override per Baris Transaksi (`OPEN-02` & `OPEN-03` — DECIDED)
1. `CASHIER` atau `OWNER` dapat menerapkan harga khusus (`final_unit_price`) pada baris item tertentu di keranjang POS.
2. Override **hanya berlaku untuk baris transaksi tersebut** dan **tidak boleh** memperbarui `product_units.sell_price`.
3. **Definisi perhitungan di server (anti-manipulasi client):**
   - Server selalu mengambil `default_unit_price` dari `product_units.sell_price` di database (tidak pernah mempercayai harga baku kiriman client).
   - Server selalu menghitung modal estimasi per satuan jual:
     $$\text{unit\_cost\_estimate} = \text{ROUND}(\text{stock\_pool.avg\_unit\_cost} \times \text{product\_unit.deduction\_qty})$$
   - Selisih dan persentase diskon efektif dihitung secara tunggal dari `final_unit_price` terhadap `default_unit_price`:
     $$\text{discount\_pct} = \frac{\text{default\_unit\_price} - \text{final\_unit\_price}}{\text{default\_unit\_price}} \times 100\%$$
   - Tidak diperbolehkan adanya diskon tambahan atau potongan terpisah di luar `final_unit_price` yang dapat menumpuk secara diam-diam dan melewati ambang batas. Evaluasi ambang batas dilakukan dengan aritmetika desimal/integer eksak di backend tanpa bergantung pada keputusan aplikasi POS.
4. **Batas diskon kasir & aturan harga modal (`OPEN-03 — DECIDED`):**
   - Ambang batas diskon kasir tanpa persetujuan Owner adalah **`5%`** dari harga jual baku, disimpan sebagai konfigurasi pada `store_settings.max_cashier_discount_pct` (nilai awal **`5.00`**) dan dapat diubah oleh `OWNER` melalui pengaturan toko (`PATCH /api/v1/settings`, dicatat di `audit_logs`).
   - **Diizinkan tanpa persetujuan Owner:** diskon sampai dengan ambang batas (`discount_pct <= max_cashier_discount_pct`, bawaan `<= 5%`) **DAN** harga akhir tetap **di atas modal** (`final_unit_price > unit_cost_estimate`).
   - **Wajib persetujuan Owner:**
     - Diskon melebihi ambang batas (`discount_pct > max_cashier_discount_pct`, bawaan `> 5%`), **ATAU**
     - Harga akhir **sama dengan atau di bawah modal** (`final_unit_price <= unit_cost_estimate`) — **selalu wajib persetujuan Owner**, berapa pun persentase diskonnya (termasuk bila diskon `<= 5%`).
   - **Contoh perhitungan (dengan batas awal 5%, harga baku Rp20.000, modal Rp15.000):**
     - `final_unit_price = Rp19.000` → diskon 5%, `> Rp15.000` (di atas modal) → **tidak perlu persetujuan Owner**.
     - `final_unit_price = Rp18.000` → diskon 10% (`> 5%`) → **wajib persetujuan Owner**.
     - `final_unit_price = Rp15.000` → sama dengan modal (`= Rp15.000`) → **wajib persetujuan Owner**.
     - `final_unit_price = Rp14.000` → di bawah modal (`< Rp15.000`) → **wajib persetujuan Owner**.
5. **Mekanisme persetujuan Owner menggunakan PIN 6 digit (`OPEN-02 — DECIDED`):**
   - Persetujuan khusus Owner menggunakan **PIN 6 digit angka** (`000000`–`999999`, tepat 6 karakter numerik) yang dimasukkan langsung oleh Owner pada perangkat POS milik kasir saat transaksi membutuhkan persetujuan.
   - **Tidak ada remote approval pada versi pertama:** Owner harus hadir secara langsung untuk memasukkan PIN.
   - **Penyimpanan & pengaturan PIN secara aman:**
     - PIN disimpan di `users.pin_hash` menggunakan **Argon2id** (tidak pernah plaintext, tidak pernah ditulis ke log).
     - Karena `bootstrap:owner` Tahap 5 menetapkan `pin_hash = NULL`, PIN **tidak** dianggap sudah tersedia secara otomatis. Owner wajib mengatur atau mengubah PIN secara aman setelah login melalui endpoint terautentikasi khusus Owner (`PUT /api/v1/auth/owner-pin`) dengan verifikasi ulang password Owner aktif, dan perubahan dicatat di `audit_logs` (`OWNER_PIN_SET` / `OWNER_PIN_UPDATED`).
     - Apabila `pin_hash IS NULL`, backend **wajib menolak** permintaan persetujuan (`409 OWNER_PIN_NOT_SET`) tanpa fallback atau bypass.
   - **Validasi server-side, single-use persisten & isolasi hak akses:**
     - Validasi PIN selalu dilakukan di backend (`POST /api/v1/auth/owner-approval`), bukan hanya di aplikasi POS.
     - Persetujuan PIN **hanya** menerbitkan token persetujuan sekali pakai berumur pendek (`approvalToken`) yang terikat ke tindakan, perangkat, kasir, serta item/harga target — **tidak pernah** membuat sesi login Owner atau memberikan akses akun Owner kepada kasir.
     - Status konsumsi `jti` token disimpan secara persisten di PostgreSQL (`owner_approval_token_consumptions` dengan `PRIMARY KEY (jti)`) dan dikonsumsi secara atomik di dalam transaksi checkout POS, sehingga tetap mencegah pemakaian ulang lintas restart API, multi-instance, maupun dua checkout paralel.
   - **Rate limiting & audit log wajib:**
     - Percobaan PIN gagal dibatasi ketat dengan rate limiting server-side (`429 RATE_LIMITED`).
     - Setiap percobaan persetujuan yang **disetujui** (`OWNER_APPROVAL_GRANTED`) maupun **ditolak/PIN salah** (`OWNER_APPROVAL_DENIED`) wajib dicatat di `audit_logs` (mencakup kasir, perangkat, konteks item/harga, tanpa pernah mencatat PIN plaintext).
6. **Audit wajib pada setiap override:** Simpan `default_unit_price`, `final_unit_price`, `avg_unit_cost_snapshot`, `override_reason` (wajib diisi), `override_approved_by` (ber-role `OWNER` jika perlu persetujuan), `override_approved_at`, `override_approval_method = 'OWNER_PIN'`, `cashier_id`, `device_id`, dan entri pada `audit_logs`.
7. **Validasi server:** Subtotal, diskon/selisih override, dan total transaksi **selalu dihitung ulang di server**.

---

## 5. Manajemen Stok, Stock Pool, MWA & Rekonsiliasi Ledger

### 5.1 Model Stock Pool (`SHARED` vs `SEPARATE`)
- **Stok Gabungan (`SHARED`):** Satu produk memiliki 1 `stock_pool` dengan satuan dasar (mis. `pcs`, `gram`, `ml`). Setiap `product_unit` memiliki `deduction_qty` ke pool tersebut.
- **Stok Terpisah (`SEPARATE`):** Satu produk memiliki ≥ 2 `stock_pool` terpisah (mis. Pool `"Pack Tersegel"` dan Pool `"Eceran"`). Penjualan tiap unit mengurangi stock pool masing-masing.

### 5.2 Pemecahan Kemasan (Package Break)
- Hanya dilakukan oleh `OWNER` untuk dua `stock_pool` berbeda **milik produk yang sama** (ditegakkan composite FK di database).
- Dijalankan dalam **satu transaksi database atomik** dengan urutan lock deterministik (`ORDER BY stock_pool.id ASC`):
  1. Validasi `source_pool.available_qty >= source_qty_deducted`.
  2. Kurangi `source_pool.on_hand_qty` sebesar `source_qty_deducted` (`PACKAGE_BREAK_OUT`).
  3. Tambahkan `target_pool.on_hand_qty` sebesar `target_qty_added = source_qty_deducted × conversion_factor` (`PACKAGE_BREAK_IN`).
  4. Transfer nilai modal ke `target_pool` memakai Moving Weighted Average.
  5. Simpan record `package_breaks` dan dua baris `stock_movements` yang saling terhubung melalui `reference_id`.

### 5.3 Rumus Ketersediaan, Anti Stok Negatif & Atomisitas Ledger
$$\text{available\_qty} = \text{on\_hand\_qty} - \text{reserved\_qty}$$

Invarian database (`CHECK` constraint PostgreSQL):
- `on_hand_qty >= 0`
- `reserved_qty >= 0`
- `reserved_qty <= on_hand_qty`

**Aturan Wajib Atomisitas & Rekonsiliasi Ledger:**
1. **Satu transaksi database:** Setiap perubahan `stock_pools.on_hand_qty` atau `stock_pools.reserved_qty` **wajib** dilakukan bersama penyisipan baris `stock_movements` (dengan nomor urut monolitik per pool `pool_seq`) di dalam **satu transaksi database ACID yang sama**. Tidak ada endpoint yang boleh memodifikasi saldo `stock_pools` secara langsung tanpa ledger movement.
2. **Mekanisme Rekonsiliasi Stok:** Sistem menyediakan verifikasi rekonsiliasi terjadwal (harian) dan on-demand oleh Owner (`POST /api/v1/inventory/reconcile`) dengan aturan eksplisit untuk dua kondisi pool:
   - **Kondisi Pool Baru (belum memiliki movement, `last_movement_seq = 0`):**
     - `COUNT(stock_movements) = 0`, `stock_pools.on_hand_qty = 0`, `stock_pools.reserved_qty = 0`, `stock_pools.avg_unit_cost = 0`, dan tidak ada item `web_orders` berstatus reservasi aktif yang merujuk pool ini.
   - **Kondisi Pool Berisi Movement (`last_movement_seq > 0`):**
     1. **Agregat Saldo:** $\text{stock\_pools.on\_hand\_qty} = \sum \text{stock\_movements.qty\_delta}$ dan $\text{stock\_pools.reserved\_qty} = \sum \text{stock\_movements.reserved\_delta}$.
     2. **Integritas & Deteksi Sequence Gap:** `COUNT(*) = last_movement_seq`, `MIN(pool_seq) = 1`, `MAX(pool_seq) = last_movement_seq`, dan untuk setiap baris `pool_seq > 1` berlaku `LAG(pool_seq) = pool_seq - 1`.
     3. **Kontinuitas Saldo & Rantai Biaya Modal (MWA):**
        - Baris `pool_seq = 1`: `on_hand_before = 0`, `reserved_before = 0`, `avg_cost_before = 0`.
        - Setiap baris `pool_seq > 1`: `on_hand_before = LAG(on_hand_after)`, `reserved_before = LAG(reserved_after)`, dan **`avg_cost_before = LAG(avg_cost_after)`**.
        - Baris terakhir (`pool_seq = last_movement_seq`): `on_hand_after = stock_pools.on_hand_qty`, `reserved_after = stock_pools.reserved_qty`, dan `avg_cost_after = stock_pools.avg_unit_cost`.
     4. **Keselarasan Reservasi Pesanan Website:** `stock_pools.reserved_qty` sama dengan total `web_order_items.base_qty_required` dari seluruh `web_orders` aktif yang berstatus reservasi (`diproses` atau `siap_diambil` dengan `stock_reserved = true`).
   - Rekonsiliasi bersifat **read-only** dan tidak pernah memodifikasi saldo secara diam-diam; bila ditemukan selisih, sistem mencatat `STOCK_RECONCILIATION_MISMATCH` di `audit_logs` dan mengirim peringatan kritis kepada Owner.

### 5.4 Peringatan Stok Menipis & Daftar Belanja Otomatis
- Status peringatan: `OUT_OF_STOCK` (`available_qty = 0`), `LOW_STOCK` (`0 < available_qty <= min_stock_qty`), `HEALTHY` (`available_qty > min_stock_qty`).
- Saran kuantitas belanja otomatis (dalam satuan dasar pool):
  $$\text{suggested\_buy\_qty} = \max(0, \text{target\_stock\_qty} - \text{available\_qty})$$

### 5.5 Moving Weighted Average (MWA) untuk Estimasi Modal & Laba Kotor
Setiap `stock_pool` menyimpan `avg_unit_cost` (`NUMERIC(16,4)`) dalam Rupiah per 1 satuan dasar (`base_unit`).

1. **Saldo Awal (`OPENING_BALANCE`) & Pembelian / Barang Masuk (`PURCHASE_IN`):**
   $$C_{\text{new}} = \frac{(Q_{\text{old}} \times C_{\text{old}}) + (Q_{\text{in}} \times C_{\text{in}})}{Q_{\text{old}} + Q_{\text{in}}}$$
   *(Jika $Q_{\text{old}} = 0$, maka $C_{\text{new}} = C_{\text{in}}$.)*
2. **Pemecahan Kemasan (`PACKAGE_BREAK_OUT` → `PACKAGE_BREAK_IN`):**
   - `source_pool`: `avg_unit_cost` tetap ($C_{\text{src}}$).
   - Biaya transfer ke `target_pool`: $C_{\text{transfer}} = \frac{C_{\text{src}}}{\text{conversion\_factor}}$, lalu `target_pool.avg_unit_cost` diperbarui memakai rumus MWA.
3. **Penjualan POS (`SALE_OUT`):**
   - `avg_unit_cost` pool tetap; snapshot ditetapkan saat checkout POS:
     $$\text{line\_cost\_total} = \text{ROUND}(\text{avg\_unit\_cost} \times \text{base\_qty\_deducted})$$
4. **Penyelesaian Pesanan Website (`WEB_ORDER_FULFILL`):**
   - `avg_unit_cost_snapshot` dan `line_cost_total` pada `web_order_items` ditetapkan **saat `WEB_ORDER_FULFILL` terjadi** (transisi ke `selesai`), karena pada momen itulah stok fisik benar-benar dikeluarkan dari inventaris. Selama status `baru`, `diproses`, atau `siap_diambil`, nilai cost snapshot tetap `NULL` dan pesanan belum diakui sebagai HPP maupun laba kotor terealisasi.
5. **Retur Penjualan ke Stok Layak Jual (`SALE_RETURN_IN`):**
   - Barang layak jual (`GOOD_RESTOCK`) masuk kembali ke pool menggunakan `sale_items.avg_unit_cost_snapshot` (modal historis), lalu `avg_unit_cost` pool dihitung ulang dengan MWA. Barang rusak (`DAMAGED_NO_RESTOCK`) tidak dikembalikan ke `on_hand_qty`, namun dicatat pada laporan retur/kerugian.
6. **Penyesuaian Stok (`ADJUSTMENT_IN` / `ADJUSTMENT_OUT`):**
   - `ADJUSTMENT_OUT`: `avg_unit_cost` tetap. `ADJUSTMENT_IN`: memakai `avg_unit_cost` pool saat ini (atau biaya eksplisit bila diisi Owner).
7. **Konsistensi Laporan HPP & Laba Kotor:**
   - HPP & laba kotor terealisasi menggabungkan: (a) seluruh `sales` dikurangi komponen retur pada `sale_returns` (memakai snapshot modal historis `sale_items.avg_unit_cost_snapshot`), dan (b) seluruh `web_orders` berstatus `selesai` (memakai snapshot modal `web_order_items.avg_unit_cost_snapshot` yang ditetapkan saat `WEB_ORDER_FULFILL`, diakui berdasarkan tanggal `completed_at`).

---

## 6. Idempotency, Pembayaran (Ledger Arus Uang) & Retur

### 6.1 Satu Sumber Kebenaran Idempotency (`idempotency_records`)
- **`idempotency_records` adalah satu-satunya sumber kebenaran idempotency** di seluruh sistem (kolom `idempotency_key` **tidak** diduplikasi di `sales`, `web_orders`, maupun tabel transaksi/mutasi lainnya; tidak ada mekanisme idempotency kedua).
- **Cakupan wajib header `Idempotency-Key` (UUID v4) — seluruh endpoint yang menghasilkan mutasi stok atau arus uang:**
  1. `POST /api/v1/pos/sales` (checkout POS: mutasi stok + arus uang masuk; `resource_type = 'SALE'`)
  2. `POST /api/v1/pos/sales/:id/returns` (retur/reversal POS: restock + arus uang keluar; `resource_type = 'SALE_RETURN'`)
  3. `POST /api/v1/public/web-orders` (pembuatan pesanan website; `resource_type = 'WEB_ORDER'`)
  4. `PATCH /api/v1/web-orders/:id/status` (transisi status pesanan website yang memicu `WEB_ORDER_RESERVE` pada `baru -> diproses`, `WEB_ORDER_RELEASE` pada `diproses/siap_diambil -> dibatalkan`, dan `WEB_ORDER_FULFILL` pada `siap_diambil -> selesai`; menggunakan `resource_type = 'WEB_ORDER'`)
  5. `POST /api/v1/inventory/opening-balance` (saldo awal stok & modal; `resource_type = 'STOCK_OPENING'`)
  6. `POST /api/v1/inventory/adjustments` (penyesuaian stok masuk/keluar; `resource_type = 'STOCK_ADJUSTMENT'`)
  7. `POST /api/v1/inventory/package-breaks` (pemecahan kemasan antar stock pool; `resource_type = 'PACKAGE_BREAK'`)
  8. `POST /api/v1/purchases/:id/receive` (penerimaan pembelian: mutasi stok + MWA; `resource_type = 'PURCHASE'`)
  9. `POST /api/v1/web-orders/:id/payments` (pencatatan arus uang masuk/keluar pesanan website; `resource_type = 'PAYMENT'`)
  10. `PATCH /api/v1/payments/:id/confirm` (`resource_type = 'PAYMENT'`) — meskipun mengoperasikan satu `payment_id` tunggal, perlindungan `idempotency_records` tetap diwajibkan agar retry akibat respons terputus mengembalikan replay `200 OK` yang konsisten, sementara percobaan konfirmasi ulang dari request baru pada pembayaran yang sudah `COMPLETED` tetap ditolak tegas `409 INVALID_STATUS_TRANSITION`.
  - *Pengecualian eksplisit:* `PATCH /api/v1/payments/:id/cancel` (opsional `Idempotency-Key`) hanya membatalkan baris `PENDING` dan tidak mengubah stok maupun saldo arus uang efektif; `POST /api/v1/purchases` hanya membuat draft tanpa mutasi stok; `POST /api/v1/inventory/reconcile` bersifat read-only.
- **Semantik `scope`, `actor_scope`, dan siklus hidup `Idempotency-Key`:**
  - Unique constraint: `UNIQUE (scope, actor_scope, idempotency_key)`.
  - **`scope`:** Identitas operasi yang stabil dan ditentukan backend berdasarkan HTTP method dan template rute/jenis operasi endpoint (mis. `POST:/api/v1/pos/sales`, `PATCH:/api/v1/web-orders/:id/status`, `POST:/api/v1/purchases/:id/receive`). Parameter path konkret seperti `:id` disertakan dalam perhitungan `request_hash` (SHA-256 atas path params + canonical body) sehingga penggunaan ulang key untuk target ID berbeda terdeteksi sebagai `409 IDEMPOTENCY_KEY_CONFLICT`.
  - **`actor_scope`:** Selalu ditetapkan oleh backend (tidak pernah diterima bebas dari input client):
    - Request terautentikasi menggunakan identitas aktor stabil **`user:<UUID>`**.
    - Request publik pembuatan pesanan website (`POST /api/v1/public/web-orders`) menggunakan namespace tetap **`public:web-order`**.
    - **Dilarang menggunakan IP address** sebagai `actor_scope` karena IP dapat berubah saat retry jaringan seluler atau dipakai bersama di balik NAT/Wi-Fi.
  - **Aturan penggunaan key:** Satu operasi bisnis logis wajib memakai **satu `Idempotency-Key` UUID v4 yang sama** untuk seluruh percobaan retry jaringan. **Key baru** wajib dibuat untuk setiap operasi bisnis yang berbeda (mis. transisi `baru -> diproses` dan transisi berikutnya `diproses -> siap_diambil` atau `siap_diambil -> selesai` pada pesanan yang sama adalah operasi bisnis terpisah yang masing-masing memakai `Idempotency-Key` baru).
- **Strategi Two-Phase Commit untuk Visibilitas Concurrency PostgreSQL (`READ COMMITTED`):**
  1. **Fase 1 — Claim (Tx 1 singkat, langsung `COMMIT`):** Menyisipkan baris `idempotency_records` dengan `status = 'PROCESSING'`, `request_hash = SHA256(payload)`, dan `locked_until = NOW() + 60s` memakai `ON CONFLICT DO NOTHING`. Karena Tx 1 langsung di-commit, status `PROCESSING` **segera terlihat** oleh request bersamaan lainnya (tidak bergantung pada baris belum di-commit).
  2. **Penanganan Konflik pada Fase 1:**
     - Jika baris sudah ada dengan `request_hash` berbeda → tolak **`409 IDEMPOTENCY_KEY_CONFLICT`**.
     - Jika `status = 'COMPLETED'` → langsung kembalikan `(response_status_code, response_body)` tersimpan + header `X-Idempotent-Replayed: true` tanpa memproses ulang.
     - Jika `status = 'PROCESSING'` dan `locked_until > NOW()` → tolak **`409 IDEMPOTENCY_IN_PROGRESS`** (`Retry-After: 2`) agar klien melakukan retry.
     - Jika `status = 'PROCESSING'` dan `locked_until <= NOW()` (recovery crash worker sebelumnya) → lakukan atomic lease takeover (`UPDATE ... WHERE status = 'PROCESSING' AND locked_until <= NOW()`) lalu lanjut ke Fase 2.
  3. **Fase 2 — Eksekusi Bisnis & Penyelesaian Atomik (Tx 2):**
     - `BEGIN` → kunci baris klaim (`SELECT ... FROM idempotency_records WHERE id = $claimId FOR UPDATE`, pastikan masih `PROCESSING`) → kunci `stock_pools ORDER BY id ASC FOR UPDATE` → eksekusi seluruh mutasi bisnis → perbarui `idempotency_records` menjadi `status = 'COMPLETED'`, `response_status_code`, `response_body`, `resource_type`, `resource_id` → **`COMMIT`**.
     - Karena data transaksi dan `status = 'COMPLETED'` di-commit dalam **satu transaksi atomik**, tidak mungkin transaksi berhasil tanpa respons idempotent tersimpan.
  4. **Penanganan Gagal (Rollback Tx 2):** Jika Tx 2 gagal karena error validasi/stok (4xx) atau kegagalan sistem (5xx), Tx 2 di-rollback dan klaim `PROCESSING` dihapus dalam transaksi cleanup singkat agar klien tidak terjebak; bila proses mati mendadak sebelum cleanup, `locked_until` menjamin recovery otomatis setelah lease berakhir.

```mermaid
sequenceDiagram
    autonumber
    participant POS as "Flutter POS (Android)"
    participant API as "NestJS API (/api/v1)"
    participant DB as "PostgreSQL Cloud"

    POS->>API: POST /pos/sales (Header: Idempotency-Key, items, payments)
    API->>DB: Tx 1: INSERT idempotency_records (PROCESSING, locked_until) ON CONFLICT DO NOTHING + COMMIT
    alt Baris sudah ada (konflik unik)
        API->>DB: SELECT idempotency_records
        alt request_hash berbeda
            API-->>POS: 409 IDEMPOTENCY_KEY_CONFLICT
        else status = COMPLETED
            API-->>POS: Replay response_status_code + response_body (X-Idempotent-Replayed: true)
        else status = PROCESSING & locked_until > NOW()
            API-->>POS: 409 IDEMPOTENCY_IN_PROGRESS (Retry-After: 2)
        end
    else Klaim berhasil (atau stale lease takeover)
        API->>DB: Tx 2 BEGIN: SELECT idempotency_records FOR UPDATE (verify PROCESSING)
        API->>DB: Validasi user, device ACTIVE, product_units, harga/override
        API->>DB: SELECT stock_pools FOR UPDATE ORDER BY id ASC
        alt Stok kurang / override tidak sah / validasi gagal
            API->>DB: Tx 2 ROLLBACK
            API->>DB: Tx 3 Cleanup: DELETE idempotency_records WHERE id=claimId AND status=PROCESSING
            API-->>POS: 409 INSUFFICIENT_STOCK / 403 OVERRIDE_APPROVAL_REQUIRED
        else Semua valid
            API->>DB: Hitung ulang subtotal, total, modal MWA, verifikasi payments
            API->>DB: Insert sales, sale_items, payments (IN/COMPLETED)
            API->>DB: Update stock_pools + Insert stock_movements (SALE_OUT, pool_seq)
            API->>DB: Insert audit_logs (jika override)
            API->>DB: Update idempotency_records (status=COMPLETED, response_body, resource_id)
            API->>DB: Tx 2 COMMIT
            API-->>POS: 201 Created (sale + payments + receipt payload)
        end
    end
```

### 6.2 `payments` sebagai Ledger Arus Uang Tunggal
Seluruh uang masuk dan keluar dicatat pada tabel `payments` dengan metode versi pertama **`CASH`**, **`BANK_TRANSFER`**, dan **`QRIS_MANUAL`** (tanpa payment gateway).

| Skenario Arus Uang | Representasi di `payments` | Aturan & Dampak |
|---|---|---|
| **Payment masuk** | `direction = 'IN'`, `status = 'COMPLETED'`, terikat ke `sale_id` atau `web_order_id` | Untuk `CASH`, wajib `tendered_amount >= amount` dan `change_amount = tendered_amount - amount`. Untuk `BANK_TRANSFER`/`QRIS_MANUAL`, `change_amount = 0` dan boleh mencatat `external_reference`. |
| **Split payment** | ≥ 2 baris `payments` (`direction = 'IN'`, `status = 'COMPLETED'`) pada `sale_id` atau `web_order_id` yang sama | Mendukung kombinasi metode (mis. sebagian `CASH` + sebagian `QRIS_MANUAL`). Total `SUM(amount)` transaksi POS wajib sama dengan `sales.total_amount`. |
| **Refund keluar** | `direction = 'OUT'`, `status = 'COMPLETED'`, terikat ke `sale_return_id` (retur POS) atau `web_order_id` (batal/refund pesanan web) | Wajib otorisasi `OWNER`. `change_amount = 0`. Mendukung split refund (≥ 1 baris `OUT`) dengan `SUM(amount) = sale_returns.total_refund_amount`. |
| **Refund sebagian** | Total `OUT COMPLETED` bernilai `0 < total_refunded < total_paid` | Mengubah `payment_status` pada `sales` / `web_orders` menjadi **`partially_refunded`**. |
| **Refund penuh** | Total `OUT COMPLETED` sama dengan `total_paid` (`total_paid > 0`) | Mengubah `payment_status` pada `sales` / `web_orders` menjadi **`refunded`**. |
| **Pembatalan pembayaran belum selesai** | Baris `payments` berstatus `PENDING` diubah menjadi `CANCELLED` (mencatat `cancelled_at`, alasan, dan `audit_logs`) | Hanya berlaku untuk pembayaran yang belum terverifikasi (`PENDING`). Baris `COMPLETED` **bersifat immutable** dan tidak boleh di-`CANCELLED` atau dihapus; koreksi wajib melalui baris baru `direction = 'OUT'`. |

**Aturan anti-redundansi & pemisahan perhitungan `payment_status` (POS vs Website):**
- `sale_returns` **tidak** menyimpan kolom `refund_method` secara terpisah agar tidak terjadi duplikasi/inkonsistensi terhadap `payments.method`. `sale_returns` hanya mencatat kewajiban retur (`total_refund_amount = SUM(sale_return_items.refund_line_amount)`), sedangkan realisasi metode & referensi pengembalian uang berada sepenuhnya pada `payments` (`direction = 'OUT'`, `sale_return_id`).
- Hanya baris `payments` berstatus **`COMPLETED`** yang dihitung ke dalam `total_paid` (`direction = 'IN'`) dan `total_refunded` (`direction = 'OUT'`); baris `PENDING` dan `CANCELLED` tidak mempengaruhi `payment_status`.
- Perhitungan `payment_status` **dipisahkan tegas** antara kanal POS dan Website:
  1. **POS (`sales.payment_status`):** Transaksi POS **hanya boleh dibuat apabila seluruh kewajiban pembayaran telah lunas** (`total_paid = sales.total_amount`, baik single maupun split payment). Oleh karena itu, POS tidak memiliki status `unpaid` maupun `partially_paid`:
     - `paid` *(status awal wajib saat checkout selesai)*: `total_paid = sales.total_amount` dan `total_refunded = 0`.
     - `partially_refunded`: `0 < total_refunded < total_paid`.
     - `refunded`: `total_paid > 0` dan `total_refunded = total_paid`.
  2. **Website (`web_orders.payment_status`) & Batas Nominal Pembayaran (Anti Overpayment v1):** Pesanan website dibuat belum dibayar dan mendukung pembayaran bertahap/DP sebelum atau saat pengambilan di toko, dengan **larangan kelebihan pembayaran pada versi pertama**:
     - Akumulasi pembayaran masuk berstatus `COMPLETED` **tidak boleh melebihi** `web_orders.total_amount` ($\text{total\_paid}_{\text{existing}} + \text{amount} \le \text{web\_orders.total\_amount}$). Pelanggaran ditolak server dengan `422 PAYMENT_EXCEEDS_ORDER_TOTAL`.
     - Validasi dijalankan secara atomik baik saat pembuatan pembayaran (`POST /api/v1/web-orders/:id/payments` `IN/COMPLETED`) maupun saat konfirmasi pembayaran `PENDING` (`PATCH /api/v1/payments/:id/confirm`), dengan mengunci baris induk **`SELECT ... FROM web_orders WHERE id = $1 FOR UPDATE`** untuk mencegah dua pembayaran/konfirmasi bersamaan melewati sisa tagihan. *(Untuk pembayaran tunai `CASH` dengan uang pecahan lebih besar, `amount` dibukukan maksimal sebesar sisa tagihan, sedangkan uang diterima dicatat pada `tendered_amount` dan kembalian pada `change_amount`.)*
     - Baris `PENDING` dan `CANCELLED` tetap tidak dihitung ke `total_paid`.
     - Domain status Website:
       - `unpaid` *(status awal saat pesanan dibuat)*: `total_paid = 0` dan `total_refunded = 0`.
       - `partially_paid`: `0 < total_paid < web_orders.total_amount` dan `total_refunded = 0`.
       - `paid`: **`total_paid = web_orders.total_amount`** dan `total_refunded = 0` *(syarat wajib sebelum `order_status` masuk ke `selesai`)*.
       - `partially_refunded`: `0 < total_refunded < total_paid`.
       - `refunded`: `total_paid > 0` dan `total_refunded = total_paid`.
     - *Catatan keputusan terbuka:* Apabila di kemudian hari toko memerlukan kebijakan overpayment yang disengaja (mis. saldo titipan pelanggan), mekanisme tersebut **tidak** diimplementasikan diam-diam dan harus diputuskan secara eksplisit oleh Owner.

### 6.3 Aturan Retur, Reversal & Refund POS (`OPEN-04` — DECIDED)
1. **Immutability & Otorisasi:** Transaksi POS yang sudah `COMPLETED` **tidak pernah dihapus**. Seluruh koreksi dilakukan melalui `sale_returns` (`PARTIAL_RETURN`, `FULL_RETURN`, atau `REVERSAL`) dan **wajib diotorisasi oleh `OWNER`**.
2. **Pemisahan Definisi `REVERSAL`, `RETURN`, dan `REFUND`:**
   - **`REVERSAL`:** Pembatalan penuh atas satu transaksi POS selesai akibat **kesalahan input kasir** (mengembalikan seluruh barang layak jual ke stok & membalik arus uang penuh).
   - **`RETURN` (`PARTIAL_RETURN` / `FULL_RETURN`):** Pengembalian sebagian atau seluruh barang oleh pelanggan setelah pembelian sah, dengan dampak stok bergantung pada kelayakan barang (`GOOD_RESTOCK` vs `DAMAGED_NO_RESTOCK`).
   - **`REFUND`:** Pencatatan arus uang keluar pada ledger `payments` (`direction = 'OUT'`, `status = 'COMPLETED'`) sebagai realisasi pengembalian uang atas `REVERSAL`, `RETURN`, atau pembatalan pesanan website yang sudah dibayar.
3. **Invarian Kuantitas & Atomisitas:**
   - Akumulasi kuantitas retur per `sale_item_id` tidak boleh melebihi kuantitas awal (`sum(qty_returned) <= sale_item.qty`), dan akumulasi refund keluar tidak boleh melebihi total uang masuk (`total_refunded <= total_paid`).
   - Pengembalian stok (`GOOD_RESTOCK`), pencatatan `stock_movements` (`SALE_RETURN_IN` + MWA historis), pencatatan barang rusak (`DAMAGED_NO_RESTOCK`), pencatatan refund keluar di `payments` (`direction = 'OUT'`), pembaruan `sales.status` & `sales.payment_status`, dan `audit_logs` dieksekusi dalam **satu transaksi database atomik**.
4. **Kebijakan Operasional `OPEN-04` (Berlaku untuk Transaksi POS — `sales` / `sale_returns`):**
   - **A. `REVERSAL` — Kesalahan input kasir:**
     - Hanya diperbolehkan pada **hari kalender operasional yang sama** dengan tanggal `sales.completed_at` berdasarkan zona waktu **`Asia/Makassar` (WITA)** (pergantian hari pukul `00:00:00 WITA`).
     - Barang yang masih layak jual dikembalikan sepenuhnya ke stok (`GOOD_RESTOCK` → `SALE_RETURN_IN`).
     - Wajib memiliki alasan (`reason`) dan tercatat dalam `audit_logs`.
   - **B. Retur barang kemasan:**
     - Batas waktu retur maksimal **2 × 24 jam (48 jam)** sejak waktu pembelian (`sales.completed_at`).
     - Wajib menunjukkan **struk transaksi** (diverifikasi melalui `receipt_number` / `sale_id`).
     - Kemasan harus masih **tersegel, utuh, dan barang masih layak jual**.
     - Barang yang memenuhi syarat dikembalikan ke stok dengan pencatatan **`GOOD_RESTOCK`** (`SALE_RETURN_IN` + MWA menggunakan `sale_items.avg_unit_cost_snapshot`).
   - **C. Barang curah, timbang, mudah rusak, atau kemasan terbuka:**
     - **Tidak menerima retur** karena perubahan pikiran pelanggan.
     - Pengecualian hanya berlaku apabila barang **terbukti cacat atau bermasalah pada saat pembelian** (diverifikasi Owner).
     - Barang cacat wajib dicatat sebagai **`DAMAGED_NO_RESTOCK`**, sehingga **tidak menambah `stock_pools.on_hand_qty`** (tidak masuk kembali ke stok barang layak jual), namun tetap tercatat pada laporan retur/kerugian.
   - **D. Kebijakan `REFUND` (Arus Uang Keluar):**
     - Pembayaran asal **tunai (`CASH`)** dikembalikan secara **tunai (`CASH`)**.
     - Pembayaran asal **transfer bank (`BANK_TRANSFER`)** atau **QRIS (`QRIS_MANUAL`)** diutamakan dikembalikan melalui **transfer bank (`BANK_TRANSFER`)**.
     - Refund **tunai (`CASH`)** untuk transaksi yang dibayar non-tunai (`BANK_TRANSFER` / `QRIS_MANUAL`) **hanya diperbolehkan dengan persetujuan eksplisit `OWNER`** (dicatat beserta alasannya di `audit_logs` dan catatan `payments`).
     - Semua refund wajib tercatat dalam ledger `payments` (`direction = 'OUT'`) dan `audit_logs`.
5. **Perbedaan Cakupan dengan Pesanan Website (`web_orders`):**
   - Aturan `REVERSAL` dan retur barang di atas berlaku untuk **transaksi POS (`sales`)** yang telah selesai.
   - **Pesanan Website (`web_orders`)** pada status `baru`, `diproses`, atau `siap_diambil` tetap mengikuti alur pembatalan pada Bagian 7: pembatalan melepaskan reservasi stok (`WEB_ORDER_RELEASE` bila ada) dan pengembalian dana bagi pesanan yang sudah `partially_paid`/`paid` dicatat pada ledger `payments` (`direction = 'OUT'`, `web_order_id`) dengan tetap mengikuti prinsip kesesuaian metode refund pada poin 4.D (tunai→tunai, non-tunai diutamakan transfer bank, atau tunai dengan persetujuan Owner). Mekanisme `web_orders` pada Bagian 7 tidak diubah.

---

## 7. Alur Pesanan Website & Reservasi Stok

### 7.1 Pemisahan Status Pesanan dan Status Pembayaran
- **`order_status` (siklus pemenuhan ambil di toko):** `baru`, `diproses`, `siap_diambil`, `selesai`, `dibatalkan`.
- **`payment_status` (siklus arus uang dari ledger `payments`):** `unpaid`, `partially_paid`, `paid`, `partially_refunded`, `refunded`.
- Transisi ke `order_status = selesai` mensyaratkan `payment_status = paid` (atau pencatatan pelunasan `payments` dalam request yang sama).
- Jika pesanan yang sudah `partially_paid` atau `paid` kemudian `dibatalkan`, sistem melepaskan reservasi stok (bila ada) dan Owner mencatat refund keluar (`payments` dengan `direction = 'OUT'`) sehingga `payment_status` berubah akurat menjadi `partially_refunded` atau `refunded`.

### 7.2 Diagram State Pesanan Website & Dampaknya pada Stok & Modal

```mermaid
stateDiagram-v2
    [*] --> baru : Pelanggan kirim pesanan\n(Stok belum direservasi,\ncost snapshot = NULL)
    baru --> diproses : Owner konfirmasi proses\n[Cek available >= qty,\nreserved_qty += base_qty,\nWEB_ORDER_RESERVE]
    baru --> dibatalkan : Owner batalkan\n[Belum ada reservasi,\ntidak ubah stok]
    diproses --> siap_diambil : Owner tandai siap\n[Reservasi tetap aktif]
    diproses --> dibatalkan : Owner batalkan\n[reserved_qty -= base_qty,\nWEB_ORDER_RELEASE]
    siap_diambil --> selesai : Pelanggan ambil & lunas\n[on_hand -= base_qty,\nreserved -= base_qty,\nWEB_ORDER_FULFILL +\nTetapkan avg_unit_cost_snapshot]
    siap_diambil --> dibatalkan : Owner batalkan / tidak diambil\n[reserved_qty -= base_qty,\nWEB_ORDER_RELEASE]
    selesai --> [*]
    dibatalkan --> [*]
```

---

## 8. Aturan Mode Offline (Aplikasi POS Android)

1. **Online-First:** Saat koneksi tersedia, POS mengambil delta katalog dari Cloud dan mengirim checkout langsung ke API.
2. **Offline-Ready Terbatas (Versi 1):**
   - SQLite menyimpan snapshot terakhir katalog dan **draft keranjang lokal**.
   - Kasir tetap dapat memindai barcode/QR (dari cache SQLite), mencari produk, dan menyusun draft keranjang.
   - **Checkout final dinonaktifkan** saat offline; UI menampilkan indikator jelas bahwa perangkat **Offline** dan keranjang berstatus **Draft Lokal (Belum Tersinkronisasi)**.
3. **Pemulihan Koneksi & Gangguan Submit:**
   - Saat online kembali, POS memanggil `POST /api/v1/pos/cart/validate` untuk menyegarkan harga/stok sebelum mengaktifkan checkout.
   - Jika koneksi terputus setelah submit checkout, POS melakukan retry aman menggunakan `Idempotency-Key` yang sama.

---

## 9. Ringkasan Status Keputusan Bisnis & Infrastruktur (`OPEN-01` s.d. `OPEN-07`)

| ID | Topik | Status | Keputusan Final / Rekomendasi |
|---|---|---|---|
| `OPEN-01` | Hosting & infrastruktur produksi | **DECIDED** | **Skema A — All-in-One VPS NVMe Jakarta** (VPS Indonesia `1 vCPU`, `1 GB RAM`, `20 GB NVMe`, Rp40.000/bulan + Swap 2 GB NVMe, menggantikan proyek lama `sawitcare-api` yang sudah tidak dipakai). Seluruh komponen berjalan terisolasi via Docker Compose (`Caddy` auto-HTTPS + `apps/web` static + `apps/api` NestJS + `PostgreSQL 16` + `MinIO` internal dengan `S3_PUBLIC_ENDPOINT` HTTPS), menggunakan domain murah `.my.id`, dan salinan backup harian terenkripsi ke Google Drive (`rclone`, gratis tanpa kartu kredit). Lihat `infra/deploy/DEPLOY-GUIDE.md`. |
| `OPEN-02` | Metode persetujuan override harga oleh Owner | **DECIDED** | PIN khusus Owner **6 digit** (disimpan sebagai hash **Argon2id** pada `users.pin_hash`, validasi di backend, rate-limited, audit log sukses & ditolak), dimasukkan langsung di perangkat POS kasir. Tanpa remote approval di v1. PIN tidak dibuat otomatis saat bootstrap (`pin_hash = NULL`) dan wajib diatur secara aman oleh Owner setelah login; persetujuan tidak menciptakan sesi Owner. |
| `OPEN-03` | Batas toleransi perubahan harga oleh Cashier | **DECIDED** | Diskon kasir tanpa persetujuan Owner maksimal **5%** dari harga jual baku (`store_settings.max_cashier_discount_pct = 5.00`, dapat diubah Owner) hanya apabila harga akhir **di atas modal** (`final_unit_price > unit_cost_estimate`). Diskon `> 5%` wajib persetujuan Owner; penjualan **sama dengan atau di bawah modal** (`final_unit_price <= unit_cost_estimate`) **selalu** wajib persetujuan Owner berapa pun persentase diskonnya. Ditegakkan penuh di backend. |
| `OPEN-04` | Kebijakan retur, reversal & refund (POS) | **DECIDED** | (A) `REVERSAL` salah input kasir hanya di hari kalender `Asia/Makassar` yang sama → restock penuh + alasan + audit; (B) Retur barang kemasan maks **2 × 24 jam**, wajib struk, kemasan tersegel utuh layak jual → `GOOD_RESTOCK`; (C) Barang curah/timbang/mudah rusak/kemasan terbuka tidak menerima retur berubah pikiran, kecuali cacat saat pembelian → `DAMAGED_NO_RESTOCK`; (D) Refund tunai→tunai, transfer/QRIS diutamakan transfer, refund tunai untuk non-tunai hanya dengan persetujuan Owner; semua tercatat di ledger `payments` & `audit_logs`. Pembatalan/refund `web_orders` tetap mengikuti Bagian 7. |
| `OPEN-05` | Versi minimum Android & spesifikasi perangkat POS | **DECIDED** | Platform **Android**, minimum **Android 10 (API 29)**, RAM minimal **4 GB**, maksimal **5 perangkat aktif** mengikuti `store_settings.max_active_pos_devices`, aplikasi **Flutter**, penyimpanan cache/draft **SQLite**, penyimpanan token & UUID v4 perangkat di **Android Keystore (`flutter_secure_storage`)** tanpa IMEI/serial/MAC/hardware ID. |
| `OPEN-06` | Printer thermal eksisting & konektivitas cetak | **DECIDED** | Menggunakan dua printer thermal yang sudah tersedia di rumah: **(1) AccessGO (warna oranye)** melalui **Bluetooth**, dan **(2) EPPOS (warna hitam/biru)** melalui **koneksi kabel/wired** (Android USB Host/OTG apabila interface aktual berupa USB printer; jenis port fisik & lebar kertas aktual **58 mm / 80 mm** wajib dikonfigurasi per printer di POS dan diverifikasi pada unit fisik). Kedua profil printer dapat disimpan bersama dan dipilih sebagai printer aktif tanpa login ulang. Kegagalan cetak **tidak boleh** membatalkan atau menduplikasi transaksi penjualan. |
| `OPEN-07` | Kebijakan penyimpanan & retensi data | Belum diputuskan | **Rekomendasi:** Transaksi, pembayaran, mutasi stok, & audit log disimpan aktif minimal **3–5 tahun**; `idempotency_records` & `refresh_tokens` expired dibersihkan setelah **30 hari**; backup harian dipertahankan **30 hari** + bulanan **12 bulan**. |
