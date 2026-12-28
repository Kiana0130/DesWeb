# Spesifikasi REST API — Cahaya Maspul (`/api/v1`)

> **Versi:** 1.8 (Fase 6A — Reporting, Read-Only Audit Logs, Owner Health Monitoring & CORS Hardening)\
> **Base Path:** `/api/v1`\
> **Format:** `application/json` (UTF-8), `multipart/form-data` khusus unggah foto\
> **Status:** Kontrak REST API (endpoint Fase 1, Fase 2 & Fase 6A telah diimplementasikan sesuai v1.8)\
> **Acuan:** `prd.md`, `agent.md`, `docs/business-rules.md` (v1.7), `docs/erd.md` (v1.5), `docs/system-architecture.md` (v1.8)

---

## 1. Konvensi Umum

### 1.1 Header Standar
| Header | Wajib pada | Keterangan |
|---|---|---|
| `Authorization` | Semua endpoint privat | `Bearer <access_token>` (JWT dengan klaim `tokenScope`: `WEB_ADMIN` \| `POS_PENDING` \| `POS_ACTIVE`) |
| `X-Device-Id` | Semua endpoint `/pos/*` & `POST /auth/session/upgrade` | UUID v4 acak buatan aplikasi dari Android Keystore; harus cocok dengan klaim JWT dan status `ACTIVE` (untuk `/pos/*`) |
| `Idempotency-Key` | Seluruh endpoint mutasi stok & arus uang:<br>• `POST /pos/sales`<br>• `POST /pos/sales/:id/returns`<br>• `POST /public/web-orders`<br>• `PATCH /web-orders/:id/status`<br>• `POST /inventory/opening-balance`<br>• `POST /inventory/adjustments`<br>• `POST /inventory/package-breaks`<br>• `POST /purchases/:id/receive`<br>• `POST /web-orders/:id/payments`<br>• `PATCH /payments/:id/confirm`<br>*(opsional pada `PATCH /payments/:id/cancel`)* | UUID v4 unik per operasi bisnis logis (key sama untuk seluruh retry operasi tersebut; key baru untuk operasi berbeda); dikelola melalui satu mekanisme tunggal `idempotency_records` |
| `X-Request-Id` | Opsional (client) / Selalu (response) | Correlation ID untuk pelacakan log |
| `X-Idempotent-Replayed` | Response replay idempotent | Bernilai `true` apabila respons berasal dari replay `idempotency_records` yang sudah `COMPLETED` |

### 1.2 Format Data & Mekanisme Idempotency
- **Uang (IDR):** Integer Rupiah (`BIGINT` di DB, integer JSON mis. `70000` — bukan float/string terformat).
- **Modal rata-rata (`avgUnitCost`):** String desimal presisi tetap (`"15.5000"`).
- **Kuantitas:** String desimal presisi hingga 3 angka (`"2.000"`, `"0.500"`); backend memvalidasi `allow_fractional_qty` per unit.
- **Waktu:** ISO-8601 UTC (`"2026-12-27T05:30:00.000Z"`). Klien menampilkan dalam **`Asia/Makassar` (WITA)**. Filter tanggal laporan (`from`, `to` berformat `YYYY-MM-DD`) dievaluasi berdasarkan batas hari `Asia/Makassar`.
- **Perilaku Idempotency (Two-Phase Claim via `idempotency_records`):**
  - **Penentuan `scope` & `actor_scope` (server-side):** `scope` dibentuk stabil dari HTTP method + template rute operasi (mis. `PATCH:/api/v1/web-orders/:id/status`); `actor_scope` ditetapkan backend (`user:<UUID>` untuk endpoint terautentikasi, `public:web-order` untuk `POST /api/v1/public/web-orders`, **tidak pernah** dari input client atau IP address). Parameter `:id` dimasukkan ke `request_hash` (SHA-256).
  - **Aturan penggunaan key:** Satu operasi bisnis logis menggunakan satu `Idempotency-Key` UUID v4 yang sama untuk seluruh retry jaringan; operasi bisnis berbeda (termasuk transisi status berikutnya pada pesanan yang sama) wajib menggunakan key baru.
  - Request pertama yang memenangkan klaim (Tx 1 commit `PROCESSING` + `locked_until = 60s`) menjalankan transaksi bisnis + menyimpan `response_body` + `status = 'COMPLETED'` secara atomik dalam Tx 2.
  - Retry identik setelah selesai mengembalikan `response_status_code` & `response_body` asli beserta header `X-Idempotent-Replayed: true`.
  - Request paralel saat request pertama masih berjalan mengembalikan `409 IDEMPOTENCY_IN_PROGRESS` + header `Retry-After: 2`.
  - Pemakaian ulang key dengan payload/target `:id` berbeda mengembalikan `409 IDEMPOTENCY_KEY_CONFLICT`.

### 1.3 Format Respons Sukses & Error
```json
{
  "data": {},
  "meta": {
    "requestId": "req_01J...",
    "timestamp": "2026-12-27T05:30:00.000Z",
    "pagination": { "page": 1, "limit": 20, "totalItems": 124, "totalPages": 7 }
  }
}
```
```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Stok tersedia tidak mencukupi untuk salah satu item.",
    "details": [
      {
        "productUnitId": "uuid-unit",
        "productName": "Mi Instan Goreng",
        "unitName": "Pack isi 5",
        "requestedBaseQty": "10.000",
        "availableBaseQty": "5.000"
      }
    ],
    "requestId": "req_01J...",
    "timestamp": "2026-12-27T05:30:00.000Z"
  }
}
```

### 1.4 Katalog Error Code
| HTTP | Error Code | Makna & Penanganan Klien |
|---|---|---|
| `400` | `VALIDATION_ERROR` | Input tidak memenuhi skema DTO; tampilkan pesan per field dari `details`. |
| `401` | `UNAUTHORIZED` / `TOKEN_EXPIRED` / `INVALID_OWNER_PIN` | Token hilang/kedaluwarsa (klien mencoba `/auth/refresh`), atau PIN 6 digit Owner tidak cocok saat otorisasi override. |
| `403` | `FORBIDDEN_ROLE` | Role tidak berwenang (mis. `CASHIER` mengakses endpoint `OWNER`). |
| `403` | `DEVICE_NOT_ACTIVE` | Perangkat masih berstatus `PENDING` (token `POS_PENDING`); arahkan ke layar menunggu persetujuan Owner. |
| `403` | `DEVICE_REVOKED` | Perangkat dicabut Owner; paksa logout lokal POS dan bersihkan sesi. |
| `403` | `OVERRIDE_APPROVAL_REQUIRED` | Harga override sama dengan atau di bawah modal (`<= modal`) atau diskon melebihi `store_settings.max_cashier_discount_pct` (bawaan `5%`) tanpa `approvalToken` valid (belum dipakai & belum kedaluwarsa) dari PIN Owner. |
| `404` | `RESOURCE_NOT_FOUND` | Entitas tidak ditemukan atau produk tidak aktif (pada kanal publik). |
| `409` | `OWNER_PIN_NOT_SET` | Owner belum mengatur PIN 6 digit (`users.pin_hash IS NULL`), sehingga persetujuan override via PIN tidak dapat diproses. |
| `409` | `INSUFFICIENT_STOCK` | `available_qty < required_base_qty` saat checkout, reservasi pesanan, atau pecah kemasan. |
| `409` | `DUPLICATE_CODE` / `DUPLICATE_SLUG` / `DUPLICATE_USERNAME` | Pelanggaran constraint unik. |
| `409` | `DEVICE_LIMIT_REACHED` | Aktivasi perangkat melebihi `store_settings.max_active_pos_devices`. |
| `409` | `INVALID_STATUS_TRANSITION` | Transisi status pesanan, pembelian, pembayaran, atau transaksi tidak diizinkan. |
| `409` | `PAYMENT_IMMUTABLE` | Mencoba membatalkan/mengubah baris `payments` yang sudah `COMPLETED` (wajib lewat refund `OUT`). |
| `409` | `IDEMPOTENCY_KEY_CONFLICT` | `Idempotency-Key` sama dipakai untuk payload berbeda. |
| `409` | `IDEMPOTENCY_IN_PROGRESS` | Request identik masih berjalan; lakukan retry setelah header `Retry-After`. |
| `422` | `FRACTIONAL_QTY_NOT_ALLOWED` | Kuantitas desimal dikirim untuk satuan diskrit (`allow_fractional_qty = false`). |
| `422` | `RETURN_QTY_EXCEEDED` / `REFUND_EXCEEDS_PAID` / `RETURN_POLICY_VIOLATION` | Total kuantitas retur melebihi item dibeli, total refund melebihi total bayar, atau permintaan melanggar kebijakan `OPEN-04` (mis. `REVERSAL` lewat hari operasional `Asia/Makassar`, retur kemasan > 48 jam, atau metode refund non-tunai ke tunai tanpa konfirmasi persetujuan Owner). |
| `422` | `PAYMENT_AMOUNT_MISMATCH` | Total pembayaran tidak sesuai kewajiban transaksi POS/retur atau nominal tunai kurang. |
| `422` | `PAYMENT_EXCEEDS_ORDER_TOTAL` | Akumulasi pembayaran `IN/COMPLETED` pesanan website akan melebihi `web_orders.total_amount` (overpayment dilarang pada v1). |
| `429` | `RATE_LIMITED` | Melebihi batas permintaan (login, approval, submit pesanan publik). |
| `500` | `INTERNAL_SERVER_ERROR` | Kesalahan tak terduga; tampilkan pesan ramah + `requestId` tanpa stack trace. |

---

## 2. Daftar Endpoint per Domain

### 2.1 Health & Endpoint Publik (Website Pelanggan)

| Method | Path | Akses | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/health/live` | `PUBLIC` | Cek proses aplikasi aktif (minimal, tanpa info internal/secret). |
| `GET` | `/api/v1/health/ready` | `PUBLIC` | Cek konektivitas PostgreSQL & Object Storage (status ringkas tanpa pesan error mentah/kredensial). |
| `GET` | `/api/v1/health/monitoring` | `OWNER` (`WEB_ADMIN`) | Ringkasan monitoring operasional: status DB & MinIO, penggunaan memori/disk, uptime, serta hasil/jadwal rekonsiliasi stok terjadwal (tanpa secret atau connection string). |
| `GET` | `/api/v1/public/store-profile` | `PUBLIC` | Profil toko resmi (nama, alamat, WA, jam buka, peta, zona waktu `Asia/Makassar`). |
| `GET` | `/api/v1/public/categories` | `PUBLIC` | Daftar kategori aktif terurut (`sort_order`). |
| `GET` | `/api/v1/public/products` | `PUBLIC` | Katalog produk aktif (`?q=&category=&sort=&featured=&page=&limit=`) beserta unit jual `is_web_visible = true`, harga baku, harga coret opsional, dan ketersediaan real-time. |
| `GET` | `/api/v1/public/products/:idOrSlug` | `PUBLIC` | Detail produk aktif beserta seluruh satuan jual web dan ketersediaan real-time. |
| `POST` | `/api/v1/public/web-orders` | `PUBLIC` (Rate-limited + `Idempotency-Key`) | Pelanggan mengajukan pesanan ambil di toko (`order_status = baru`, `payment_status = unpaid`, `stock_reserved = false`, cost snapshot `null`). |

---

### 2.2 Autentikasi, Enrollment Perangkat & Otorisasi Owner

> [!IMPORTANT]
> **Tidak ada endpoint registrasi Owner publik.** Akun `OWNER` pertama hanya dibuat melalui script bootstrap server-side (`bootstrap:owner`).

| Method | Path | Akses | Deskripsi |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | `PUBLIC` (Rate-limited) | Login web admin (`clientType: "WEB_ADMIN"`) atau POS (`clientType: "POS"`, wajib `deviceIdentifier` UUID v4 acak aplikasi, `deviceName`, `osVersion`, `appVersion`).<br>• **POS device baru:** otomatis didaftarkan dengan `status = PENDING` dan mengembalikan JWT terbatas (`tokenScope = POS_PENDING`, tanpa refresh token operasional).<br>• **POS device `PENDING`:** mengembalikan JWT terbatas `POS_PENDING`.<br>• **POS device `REVOKED`:** ditolak `403 DEVICE_REVOKED`.<br>• **POS device `ACTIVE`:** mengembalikan JWT penuh `POS_ACTIVE` + refresh token terikat perangkat. |
| `GET` | `/api/v1/auth/me` | `WEB_ADMIN` \| `POS_PENDING` \| `POS_ACTIVE` | Mengembalikan profil user, role, dan status perangkat terkini (dipakai HP `PENDING` untuk mengecek apakah Owner sudah mengaktifkan perangkat). |
| `POST` | `/api/v1/auth/session/upgrade` | `POS_PENDING` (+ `X-Device-Id`) | Setelah perangkat berstatus `ACTIVE` oleh Owner, menukar JWT `POS_PENDING` menjadi JWT penuh `POS_ACTIVE` + refresh token terikat perangkat. |
| `POST` | `/api/v1/auth/refresh` | `PUBLIC` (Refresh Token) | Rotasi refresh token untuk `WEB_ADMIN` atau `POS_ACTIVE` (ditolak jika user nonaktif atau perangkat `REVOKED`). |
| `POST` | `/api/v1/auth/logout` | `WEB_ADMIN` \| `POS_PENDING` \| `POS_ACTIVE` | Mencabut refresh token sesi aktif. |
| `PUT` | `/api/v1/auth/owner-pin` | `OWNER` (`WEB_ADMIN`) | *(Fase 2)* Menetapkan atau mengubah PIN persetujuan **6 digit** Owner secara aman (`currentPassword`, `pin`, `confirmPin`). Wajib verifikasi ulang password Owner aktif, menyimpan hash **Argon2id** ke `users.pin_hash` (karena bootstrap Tahap 5 menyetel `pin_hash = NULL`), dan mencatat `OWNER_PIN_SET` / `OWNER_PIN_UPDATED` di `audit_logs`. |
| `POST` | `/api/v1/auth/owner-approval` | `POS_ACTIVE` (+ `X-Device-Id`, Rate-limited) | *(Fase 2 — `OPEN-02 DECIDED`)* Memverifikasi **PIN 6 digit Owner** (Argon2id terhadap `users.pin_hash`) yang dimasukkan pada perangkat POS kasir untuk override harga sama dengan/di bawah modal (`<= modal`) atau diskon `> max_cashier_discount_pct` (bawaan `5%`). Menolak `409 OWNER_PIN_NOT_SET` bila PIN belum diatur, menolak `401 INVALID_OWNER_PIN` jika salah, membatasi percobaan gagal (`429 RATE_LIMITED`), mencatat setiap hasil (`OWNER_APPROVAL_GRANTED` / `OWNER_APPROVAL_DENIED`) ke `audit_logs`, dan menerbitkan `approvalToken` sekali pakai berumur pendek terikat ke perangkat, kasir, serta item/harga target (konsumsi JTI persisten di PostgreSQL `owner_approval_token_consumptions`) **tanpa** membuat sesi login Owner. Tanpa remote approval di v1. |

---

### 2.3 Pengaturan Toko, Pengguna & Perangkat (`OWNER` Only)

| Method | Path | Akses | Deskripsi |
|---|---|---|---|
| `GET` / `PATCH` | `/api/v1/settings` | `OWNER` | Membaca / memperbarui `store_settings` (profil toko, `maxActivePosDevices`, konfigurasi struk; serta pada Fase 2: `maxCashierDiscountPct` dengan nilai awal `5.00` sesuai `OPEN-03` dan status `priceOverridePolicyMode = "OWNER_PIN"` sesuai `OPEN-02`). Dicatat di `audit_logs`. |
| `GET` / `POST` / `PATCH` | `/api/v1/users` / `/:id` | `OWNER` | Kelola akun `CASHIER` individual (buat, ubah, nonaktifkan, reset password). Menonaktifkan user mencabut seluruh refresh token aktifnya. *(PIN approval 6 digit khusus milik `OWNER` dan dikelola terpisah melalui `PUT /api/v1/auth/owner-pin`.)* |
| `GET` | `/api/v1/devices` | `OWNER` | Daftar seluruh perangkat POS (`PENDING`, `ACTIVE`, `REVOKED`), pendaftar, waktu terakhir aktif, dan kuota (`activeCount / maxActivePosDevices`). |
| `POST` | `/api/v1/devices/:id/activate` | `OWNER` | Mengaktifkan perangkat `PENDING` → `ACTIVE` secara atomik dengan `SELECT store_settings FOR UPDATE` + cek kuota. Dicatat di `audit_logs`. |
| `POST` | `/api/v1/devices/:id/revoke` | `OWNER` | Mencabut perangkat → `REVOKED` dan langsung mencabut seluruh `refresh_tokens` perangkat tersebut. |

---

### 2.4 Katalog, Multi-Satuan, Kode & Harga (`OWNER` Write)

| Method | Path | Akses | Deskripsi |
|---|---|---|---|
| `GET` / `POST` / `PATCH` | `/api/v1/categories` / `/:id` | `OWNER` (`GET` juga `POS_ACTIVE`) | Kelola kategori. |
| `GET` / `POST` / `PATCH` | `/api/v1/products` / `/:id` | `OWNER` | Kelola produk (metadata, SKU, `stock_mode`, status aktif/unggulan) beserta stock pool & satuan awal. |
| `POST` / `DELETE` | `/api/v1/products/:id/image` | `OWNER` | Unggah (`multipart/form-data`, maks 5 MB) atau hapus foto produk di Object Storage. |
| `POST` / `PATCH` | `/api/v1/products/:id/units` / `/product-units/:unitId` | `OWNER` | Tambah/ubah satuan jual (`deductionQty`, `sellPrice`, `originalPrice`, `allowFractionalQty`, `isWebVisible`). `product_id` & `stock_pool_id` tidak dapat dipindah bila unit sudah memiliki histori transaksi. Perubahan harga wajib `reason` dan mencatat `price_histories` + `audit_logs`. |
| `POST` / `PATCH` / `DELETE` | `/api/v1/product-units/:unitId/codes` / `/product-codes/:codeId` | `OWNER` | Tambah/nonaktifkan barcode pabrik atau generate QR internal (validasi unik aktif global). |
| `GET` | `/api/v1/product-units/:unitId/price-histories` | `OWNER` | Riwayat perubahan harga baku satuan tersebut. |

---

### 2.5 Inventaris, Stock Pool, Pecah Kemasan, Pembelian & Rekonsiliasi (`OWNER` Only)

| Method | Path | Akses | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/stock-pools` | `OWNER` | Daftar semua stock pool (`onHandQty`, `reservedQty`, `availableQty`, `minStockQty`, `targetStockQty`, `avgUnitCost`, `lastMovementSeq`, status low-stock). |
| `POST` / `PATCH` | `/api/v1/products/:id/stock-pools` / `/stock-pools/:poolId` | `OWNER` | Tambah stock pool (mode `SEPARATE`) atau ubah nama, `minStockQty`, `targetStockQty`. Saldo fisik/reserved **tidak pernah** dapat diubah langsung lewat PATCH. |
| `POST` | `/api/v1/inventory/opening-balance` | `OWNER` (**`Idempotency-Key`**) | Input saldo awal & modal awal per pool saat stok opname awal (`OPENING_BALANCE`, atomik + `stock_movements`, dilindungi `idempotency_records`). |
| `POST` | `/api/v1/inventory/adjustments` | `OWNER` (**`Idempotency-Key`**) | Penyesuaian stok (`ADJUSTMENT_IN` / `ADJUSTMENT_OUT`, wajib `reason`, atomik + `stock_movements`, dilindungi `idempotency_records`). |
| `POST` | `/api/v1/inventory/package-breaks` | `OWNER` (**`Idempotency-Key`**) | Pemecahan kemasan atomik antar dua pool berbeda dari **produk yang sama** (`sourcePoolId`, `targetPoolId`, `sourceQtyDeducted`, `conversionFactor`, `note`), dilindungi `idempotency_records`. |
| `GET` | `/api/v1/inventory/movements` | `OWNER` | Riwayat ledger `stock_movements` terurut per `pool_seq` / waktu (`?stockPoolId=&movementType=&from=&to=&page=&limit=`). |
| `POST` | `/api/v1/inventory/reconcile` | `OWNER` | Menjalankan pemeriksaan rekonsiliasi read-only untuk pool baru (`last_movement_seq = 0`) maupun pool bermutasi (`last_movement_seq > 0`): agregat `SUM(qty_delta/reserved_delta)`, deteksi sequence gap (`COUNT(*) = last_movement_seq`, `MIN = 1`, `MAX = last_movement_seq`, `LAG(pool_seq) = pool_seq - 1`), kontinuitas saldo & rantai biaya MWA (`avg_cost_before = LAG(avg_cost_after)`), serta reservasi aktif `web_orders`. Mengembalikan laporan detail dan mencatat ke `audit_logs` tanpa memodifikasi saldo. |
| `GET` | `/api/v1/inventory/low-stock` | `OWNER` | Daftar pool dengan `availableQty <= minStockQty`. |
| `GET` | `/api/v1/inventory/shopping-list` | `OWNER` | Daftar belanja otomatis `suggestedBuyQty = max(0, targetStockQty - availableQty)` beserta estimasi biaya beli. |
| `GET` / `POST` | `/api/v1/purchases` | `OWNER` | Daftar / buat draft pembelian (`supplierName`, `items[]` dengan `productId`, `stockPoolId`, opsional `productUnitId`). |
| `POST` | `/api/v1/purchases/:id/receive` | `OWNER` (**`Idempotency-Key`**) | Konfirmasi penerimaan barang (atomik + `idempotency_records`): tambah `on_hand_qty`, hitung ulang `avg_unit_cost` (MWA), catat `PURCHASE_IN` (`pool_seq`) dan `audit_logs`. |

---

### 2.6 Operasional POS Android (`POS_ACTIVE` Only)

| Method | Path | Akses | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/pos/sync/catalog` | `POS_ACTIVE` | Delta sync katalog untuk cache SQLite (`?updatedSince=ISO8601`). |
| `GET` | `/api/v1/pos/lookup/code/:code` | `POS_ACTIVE` | Lookup real-time hasil scan barcode/QR → mengembalikan tepat 1 `product_unit` + harga baku + `availableQty`. |
| `POST` | `/api/v1/pos/cart/validate` | `POS_ACTIVE` | Validasi ulang draft keranjang lokal setelah online kembali (deteksi perubahan harga, stok, atau kebutuhan approval override). |
| `POST` | `/api/v1/pos/sales` | `POS_ACTIVE` (**`Idempotency-Key`**) | Checkout final POS atomik (two-phase idempotency, row locking, kalkulasi ulang server-side, penegakan kebijakan `OPEN-03`: diskon `<= maxCashierDiscountPct` [5%] & harga `> modal` tanpa approval, sedangkan diskon `> maxCashierDiscountPct` atau harga `<= modal` wajib `approvalToken` valid dari PIN Owner dengan konsumsi JTI persisten atomik di `owner_approval_token_consumptions`, MWA snapshot, split/single `payments` `IN/COMPLETED` yang **wajib melunasi penuh `total_amount`** sehingga `sales.payment_status` selalu dimulai dari `paid`, `stock_movements`, `audit_logs`). |
| `GET` | `/api/v1/pos/sales` | `POS_ACTIVE` \| `WEB_ADMIN` | Riwayat transaksi (`CASHIER` dibatasi pada transaksi miliknya sendiri; `OWNER` melihat semua). `paymentStatus` bernilai `paid` \| `partially_refunded` \| `refunded`. |
| `GET` | `/api/v1/pos/sales/:id/receipt` | `POS_ACTIVE` \| `WEB_ADMIN` | Payload struk digital & cetak ulang printer ESC/POS (`CASHIER` dibatasi transaksi sendiri). |
| `POST` | `/api/v1/pos/sales/:id/returns` | **`OWNER`** (**`Idempotency-Key`**) | Eksekusi `PARTIAL_RETURN`, `FULL_RETURN`, atau `REVERSAL` secara atomik dengan penegakan kebijakan `OPEN-04`:<br>• `REVERSAL`: hanya di hari kalender `Asia/Makassar` yang sama dengan `sales.completed_at`, restock penuh barang layak jual, wajib `reason`.<br>• Retur barang kemasan: maks 2 × 24 jam sejak `sales.completed_at`, verifikasi struk, kemasan tersegel utuh → `GOOD_RESTOCK` (`SALE_RETURN_IN` + MWA historis).<br>• Barang curah/timbang/mudah rusak/kemasan terbuka: hanya jika cacat saat pembelian → wajib `DAMAGED_NO_RESTOCK` (tidak menambah `on_hand_qty`).<br>• Refund (`refundPayments`, `payments` `direction = OUT`): tunai→tunai, transfer/QRIS diutamakan `BANK_TRANSFER`; refund `CASH` untuk pembayaran non-tunai wajib persetujuan eksplisit `OWNER` + alasan tercatat di `audit_logs`.<br>Memperbarui `sales.status` & `sales.payment_status` (`paid` → `partially_refunded` / `refunded`) dan mencatat `audit_logs`. |

**Contoh Payload `POST /api/v1/pos/sales` (Mendukung Split Payment):**
```json
{
  "items": [
    {
      "productUnitId": "uuid-unit-mi-pack",
      "qty": "2.000",
      "codeScanned": "8991234567890",
      "overridePrice": null,
      "overrideReason": null,
      "approvalToken": null
    },
    {
      "productUnitId": "uuid-unit-gula-1kg",
      "qty": "1.000",
      "codeScanned": null,
      "overridePrice": 15000,
      "overrideReason": "Langganan beli banyak",
      "approvalToken": "eyJ..."
    }
  ],
  "payments": [
    { "method": "CASH", "amount": 20000, "tenderedAmount": 50000, "externalReference": null },
    { "method": "QRIS_MANUAL", "amount": 30000, "tenderedAmount": null, "externalReference": "QRIS-8821" }
  ],
  "note": ""
}
```

**Contoh Payload `POST /api/v1/pos/sales/:id/returns`:**
```json
{
  "returnType": "PARTIAL_RETURN",
  "reason": "Kemasan mi salah pilih oleh pembeli",
  "items": [
    {
      "saleItemId": "uuid-sale-item",
      "qtyReturned": "1.000",
      "restockCondition": "GOOD_RESTOCK"
    }
  ],
  "refundPayments": [
    { "method": "CASH", "amount": 17500, "externalReference": null, "note": "Kembalian tunai retur" }
  ]
}
```

---

### 2.7 Manajemen Pesanan Website & Ledger Pembayaran (`OWNER` Only)

| Method | Path | Akses | Deskripsi |
|---|---|---|---|
| `GET` / `GET :id` | `/api/v1/web-orders` / `/:id` | `OWNER` | Daftar & detail pesanan (`?q=&orderStatus=&paymentStatus=&from=&to=&page=&limit=`), termasuk status reservasi, daftar `payments`, dan cost snapshot (terisi setelah `selesai`). |
| `PATCH` | `/api/v1/web-orders/:id/status` | `OWNER` (**`Idempotency-Key`**) | Ubah `order_status` sesuai mesin state (dilindungi `idempotency_records` dengan `resource_type = 'WEB_ORDER'`; setiap transisi status memakai `Idempotency-Key` tersendiri):<br>• `baru -> diproses`: reservasi stok (`WEB_ORDER_RESERVE`).<br>• `diproses -> siap_diambil`: reservasi tetap aktif.<br>• `siap_diambil -> selesai`: syarat `payment_status = paid`; kurangi fisik & lepas reservasi (`WEB_ORDER_FULFILL`) sekaligus **menetapkan `avg_unit_cost_snapshot`, `line_cost_total`, `total_cost_amount`, dan `gross_profit_estimate`**.<br>• `-> dibatalkan`: lepas reservasi bila ada (`WEB_ORDER_RELEASE`). |
| `POST` | `/api/v1/web-orders/:id/payments` | `OWNER` (**`Idempotency-Key`**) | Mencatat entri ledger `payments` untuk pesanan web (dilindungi `idempotency_records`, `resource_type = 'PAYMENT'`): `direction = "IN"` (status `PENDING` menunggu verifikasi atau langsung `COMPLETED`, mendukung DP/split payment) atau `direction = "OUT"` (refund sebagian/penuh bila pesanan dibatalkan/disesuaikan, mengikuti prinsip kesesuaian metode refund `OPEN-04`: tunai→tunai, transfer/QRIS diutamakan transfer bank, atau tunai dengan persetujuan Owner). Saat mencatat `IN/COMPLETED`, server mengunci `web_orders FOR UPDATE` dan menolak `422 PAYMENT_EXCEEDS_ORDER_TOTAL` bila akumulasi `total_paid` melebihi `web_orders.total_amount`. Otomatis menghitung ulang `web_orders.payment_status` (`unpaid` \| `partially_paid` \| `paid` saat `total_paid = total_amount` \| `partially_refunded` \| `refunded`). |
| `PATCH` | `/api/v1/payments/:id/confirm` | `OWNER` (**`Idempotency-Key`**) | Mengonfirmasi baris `payments` yang masih `PENDING` menjadi `COMPLETED` (`paid_at = NOW()`), mengunci `web_orders FOR UPDATE` untuk memvalidasi `total_paid + amount <= web_orders.total_amount` (tolak `422 PAYMENT_EXCEEDS_ORDER_TOTAL` bila berlebih), dan menghitung ulang `payment_status` induk. Dilindungi `idempotency_records` agar retry setelah respons terputus mengembalikan `200 OK` (`X-Idempotent-Replayed: true`), sementara request baru pada pembayaran yang sudah `COMPLETED` tetap ditolak `409 INVALID_STATUS_TRANSITION`. |
| `PATCH` | `/api/v1/payments/:id/cancel` | `OWNER` (*opsional `Idempotency-Key`*) | Membatalkan baris `payments` yang masih **`PENDING`** menjadi `CANCELLED` (wajib `reason`). Ditolak `409 PAYMENT_IMMUTABLE` apabila status sudah `COMPLETED`. |

#### Diagram Sequence Pesanan Website, Pembayaran Terpisah & Cost Snapshot saat `WEB_ORDER_FULFILL`

```mermaid
sequenceDiagram
    autonumber
    participant CUST as "Website Pelanggan"
    participant ADMIN as "Website Admin (Owner)"
    participant API as "NestJS API"
    participant DB as "PostgreSQL Cloud"

    CUST->>API: POST /public/web-orders (Idempotency-Key)
    API->>DB: Two-Phase Idempotency + Simpan web_orders (baru, unpaid, cost=NULL)
    API-->>CUST: 201 Created

    ADMIN->>API: PATCH /web-orders/:id/status { orderStatus: "diproses" } (Idempotency-Key #1)
    API->>DB: Two-Phase Idempotency + SELECT stock_pools FOR UPDATE ORDER BY id ASC
    API->>DB: reserved_qty += base_qty + Insert WEB_ORDER_RESERVE (pool_seq)
    API->>DB: Update order_status=diproses, stock_reserved=true + COMMIT
    API-->>ADMIN: 200 OK

    ADMIN->>API: POST /web-orders/:id/payments { direction: "IN", method: "BANK_TRANSFER", status: "PENDING" } (Idempotency-Key #2)
    API->>DB: Insert payments (PENDING)
    ADMIN->>API: PATCH /payments/:paymentId/confirm (Idempotency-Key #3)
    API->>DB: Lock web_orders FOR UPDATE + Cek total_paid + amount <= total_amount
    API->>DB: Update payments (COMPLETED) + Recalculate web_orders.payment_status=paid

    ADMIN->>API: PATCH /web-orders/:id/status { orderStatus: "selesai" } (Idempotency-Key #4)
    API->>DB: Two-Phase Idempotency + Verifikasi payment_status=paid + SELECT stock_pools FOR UPDATE
    API->>DB: on_hand -= base_qty, reserved -= base_qty + Insert WEB_ORDER_FULFILL (pool_seq)
    API->>DB: Tetapkan avg_unit_cost_snapshot & line_cost_total pada web_order_items
    API->>DB: Simpan total_cost_amount & gross_profit_estimate pada web_orders + COMMIT
    API-->>ADMIN: 200 OK
```

---

### 2.8 Laporan & Audit Log (`OWNER` Only — Fase 6A)

Seluruh endpoint di bawah ini **khusus `OWNER` (`WEB_ADMIN`)** dan menolak `CASHIER` (`403 FORBIDDEN_ROLE`). Rentang tanggal (`period=daily|weekly|monthly|custom`, `date`, `from`, `to` berformat `YYYY-MM-DD`) dievaluasi berdasarkan batas hari **`Asia/Makassar` (WITA)**.

| Method | Path | Akses | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/reports/sales-summary` | `OWNER` | Ringkasan penjualan (harian/mingguan/bulanan/rentang): jumlah transaksi, gross sales, diskon, net sales, jumlah retur/reversal, refund, net sales setelah koreksi, item terjual, dan deret harian WITA (`?period=&date=&from=&to=&channel=ALL\|POS\|WEB`). |
| `GET` | `/api/v1/reports/sales-by-product` | `OWNER` | Breakdown penjualan per produk & satuan jual (tidak mencampur multi-unit): SKU, satuan jual, kuantitas, revenue, diskon, retur, net quantity, net revenue, dan paginasi (`?period=&date=&from=&to=&channel=&page=&limit=`). |
| `GET` | `/api/v1/reports/sales-by-cashier` | `OWNER` | Performa per kasir (berdasarkan aktor pembuat transaksi): jumlah transaksi, total penjualan, diskon, retur, refund, dan net sales. |
| `GET` | `/api/v1/reports/payments-cash-flow` | `OWNER` | Rekap arus kas dari sumber tunggal tabel `payments`, dipisah berdasarkan `direction` (`IN`/`OUT`), `method` (`CASH`, `BANK_TRANSFER`, `QRIS_MANUAL`), dan `status` (`COMPLETED`, `PENDING`, `CANCELLED`). Pembayaran `PENDING` tidak dihitung sebagai uang diterima; refund `OUT` tidak dihitung sebagai pendapatan. |
| `GET` | `/api/v1/reports/hpp-gross-profit` | `OWNER` | Estimasi HPP & laba kotor berbasis **historical MWA cost snapshot** (`sale_items` & `web_order_items` yang sudah `selesai`), memperhitungkan retur `GOOD_RESTOCK`, mengecualikan web order belum `selesai`, tanpa floating-point (integer Rupiah / `BigInt`). |
| `GET` | `/api/v1/reports/inventory-valuation` | `OWNER` | Valuasi stok aktual per `stock_pool` (`onHandQty`, `reservedQty`, `availableQty`, `avgUnitCost`, estimasi nilai persediaan) tanpa menghitung `reservedQty` sebagai terjual dan tanpa double-counting produk `SHARED`/`SEPARATE`. |
| `GET` | `/api/v1/reports/reconciliation-status` | `OWNER` | Status rekonsiliasi stok terbaru (menjalankan/menyajikan verifikasi `POST /api/v1/inventory/reconcile` & hasil scheduler): status keseluruhan, jumlah pool diperiksa, pool anomali, sequence gap, saldo mismatch, average-cost chain mismatch, reservation mismatch, dan timestamp. |
| `GET` | `/api/v1/audit-logs` | `OWNER` | Penelusuran **read-only** `audit_logs` dengan filter (`?actorId=&action=&entityType=&from=&to=&page=&limit=`). Tidak menyediakan endpoint mutasi/hapus. |
| `GET` | `/api/v1/audit-logs/:id` | `OWNER` | Detail satu entri `audit_logs` (read-only), termasuk metadata JSON & `request_id`. |
