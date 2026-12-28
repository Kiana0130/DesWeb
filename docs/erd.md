# Entity Relationship Diagram (ERD) & Desain Skema PostgreSQL — Cahaya Maspul

> **Versi:** 1.5 (Fase 2 Hardening Revision — Persistent Single-Use Approval Token & `OPEN-03` Consistency)\
> **Target DBMS:** PostgreSQL 16+ (Cloud)\
> **Status:** Skema relasional Fase 1 (Batch 1: 11 tabel) dan Fase 2 (Batch 2: 12 tabel + migrasi `0002` `owner_approval_token_consumptions`: total 24 tabel) telah diimplementasikan\
> **Acuan:** `prd.md`, `agent.md`, `docs/business-rules.md` (v1.5)

> [!NOTE]
> Migrasi Batch 1 (`0000_batch1_core_schema.sql`), Batch 2 (`0001_batch2_operations_schema.sql`), dan hardening single-use approval token (`0002_owner_approval_token_consumptions.sql`) tersedia di `apps/api/drizzle/`. Migrasi historis Batch 1 dan Batch 2 tidak diubah.

---

## 1. Konvensi Tipe Data & Integritas PostgreSQL

| Kategori | Tipe PostgreSQL | Alasan |
|---|---|---|
| Primary Key | `UUID` | Aman terhadap enumerasi ID, ramah offline/idempotency, mudah digabung tanpa bentrok sequence. |
| Identitas Perangkat (`device_identifier`) | `UUID` | UUID v4 acak buatan aplikasi (disimpan di Android Keystore), bukan IMEI atau hardware ID. |
| Waktu | `TIMESTAMPTZ` | Disimpan dalam UTC (`NOW()`), ditampilkan sebagai `Asia/Makassar` (WITA) di seluruh UI/struk/laporan. |
| Nominal Uang (IDR) | `BIGINT` | Bilangan bulat Rupiah tanpa desimal; bebas dari galat presisi floating-point. |
| Harga Modal Rata-Rata / Satuan Dasar | `NUMERIC(16,4)` | MWA akurat hingga 4 desimal untuk satuan dasar kecil (`gram`, `ml`) tanpa floating-point. |
| Kuantitas & Konversi | `NUMERIC(14,3)` | Mendukung unit diskrit (`1.000`) maupun timbang/curah (`0.250 kg`, `1.500 L`) dengan presisi tetap. |
| Status & Tipe Terbatas | `VARCHAR(32)` + `CHECK` constraint | Evolusi migrasi bertahap lebih aman tanpa lock `ALTER TYPE`. |
| Payload Audit & Idempotency | `JSONB` | Penyimpanan snapshot terstruktur untuk replay respons idempotent & audit trail. |

---

## 2. Diagram ERD (Mermaid)

```mermaid
erDiagram
    store_settings {
        uuid id PK
        boolean singleton_guard UK
        varchar store_name
        varchar address
        varchar phone
        varchar whatsapp
        varchar opening_hours
        int max_active_pos_devices
        varchar price_override_policy_mode
        numeric max_cashier_discount_pct
        bigint max_cashier_discount_amount
        varchar timezone
        timestamptz updated_at
    }

    users {
        uuid id PK
        varchar username UK
        varchar full_name
        varchar password_hash
        varchar pin_hash
        varchar role
        boolean is_active
        timestamptz last_login_at
        timestamptz created_at
        timestamptz updated_at
    }

    refresh_tokens {
        uuid id PK
        uuid user_id FK
        uuid device_id FK
        char token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
        uuid replaced_by_token_id FK
        timestamptz created_at
    }

    devices {
        uuid id PK
        uuid device_identifier UK
        varchar name
        varchar platform
        varchar os_version
        varchar app_version
        varchar status
        uuid registered_by FK
        uuid approved_by FK
        timestamptz approved_at
        timestamptz revoked_at
        timestamptz last_seen_at
        timestamptz created_at
        timestamptz updated_at
    }

    categories {
        uuid id PK
        varchar name
        varchar slug UK
        text description
        varchar icon
        int sort_order
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    products {
        uuid id PK
        varchar sku UK
        varchar name
        varchar slug UK
        uuid category_id FK
        text description
        text image_url
        varchar stock_mode
        boolean is_featured
        boolean is_active
        uuid created_by FK
        uuid updated_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    stock_pools {
        uuid id PK
        uuid product_id FK
        varchar name
        varchar base_unit
        numeric on_hand_qty
        numeric reserved_qty
        numeric min_stock_qty
        numeric target_stock_qty
        numeric avg_unit_cost
        bigint last_movement_seq
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    product_units {
        uuid id PK
        uuid product_id FK
        uuid stock_pool_id FK
        varchar name
        varchar unit_symbol
        numeric deduction_qty
        bigint sell_price
        bigint original_price
        boolean allow_fractional_qty
        boolean is_default_web_unit
        boolean is_web_visible
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    product_codes {
        uuid id PK
        uuid product_unit_id FK
        varchar code
        varchar code_type
        boolean is_active
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    price_histories {
        uuid id PK
        uuid product_unit_id FK
        bigint old_sell_price
        bigint new_sell_price
        bigint old_original_price
        bigint new_original_price
        text reason
        uuid changed_by FK
        timestamptz created_at
    }

    stock_movements {
        uuid id PK
        uuid stock_pool_id FK
        bigint pool_seq
        varchar movement_type
        numeric qty_delta
        numeric reserved_delta
        numeric on_hand_before
        numeric on_hand_after
        numeric reserved_before
        numeric reserved_after
        numeric unit_cost_snapshot
        numeric avg_cost_before
        numeric avg_cost_after
        varchar reference_type
        uuid reference_id
        text reason
        uuid actor_id FK
        uuid device_id FK
        timestamptz created_at
    }

    package_breaks {
        uuid id PK
        uuid product_id FK
        uuid source_pool_id FK
        uuid target_pool_id FK
        numeric source_qty_deducted
        numeric conversion_factor
        numeric target_qty_added
        numeric transferred_unit_cost
        text note
        uuid actor_id FK
        timestamptz created_at
    }

    purchases {
        uuid id PK
        varchar purchase_number UK
        varchar supplier_name
        varchar status
        bigint total_cost
        text note
        timestamptz received_at
        uuid created_by FK
        uuid received_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    purchase_items {
        uuid id PK
        uuid purchase_id FK
        uuid product_id FK
        uuid stock_pool_id FK
        uuid product_unit_id FK
        varchar purchase_unit_label
        numeric qty_received
        numeric base_qty_added
        bigint line_total_cost
        numeric unit_cost_per_base
    }

    sales {
        uuid id PK
        varchar receipt_number UK
        uuid cashier_id FK
        uuid device_id FK
        varchar status
        varchar payment_status
        bigint subtotal_amount
        bigint discount_override_total
        bigint total_amount
        bigint total_cost_amount
        bigint gross_profit_estimate
        text note
        timestamptz completed_at
        timestamptz created_at
    }

    sale_items {
        uuid id PK
        uuid sale_id FK
        uuid product_id FK
        uuid product_unit_id FK
        uuid stock_pool_id FK
        varchar product_name_snapshot
        varchar unit_name_snapshot
        varchar code_scanned_snapshot
        numeric qty
        numeric deduction_qty_snapshot
        numeric base_qty_deducted
        bigint default_unit_price
        bigint final_unit_price
        boolean is_price_overridden
        text override_reason
        uuid override_approved_by FK
        timestamptz override_approved_at
        varchar override_approval_method
        numeric avg_unit_cost_snapshot
        bigint line_cost_total
        bigint line_subtotal
    }

    sale_returns {
        uuid id PK
        varchar return_number UK
        uuid sale_id FK
        varchar return_type
        text reason
        bigint total_refund_amount
        boolean restock_items
        uuid requested_by FK
        uuid authorized_by FK
        timestamptz authorized_at
        timestamptz created_at
    }

    sale_return_items {
        uuid id PK
        uuid sale_return_id FK
        uuid sale_id FK
        uuid sale_item_id FK
        numeric qty_returned
        numeric base_qty_restocked
        bigint refund_line_amount
        varchar restock_condition
    }

    web_orders {
        uuid id PK
        varchar order_number UK
        varchar customer_name
        varchar customer_phone
        varchar pickup_time_note
        text customer_note
        varchar order_status
        varchar payment_status
        bigint subtotal_amount
        bigint total_amount
        bigint total_cost_amount
        bigint gross_profit_estimate
        boolean stock_reserved
        uuid processed_by FK
        timestamptz processed_at
        uuid completed_by FK
        timestamptz completed_at
        uuid cancelled_by FK
        timestamptz cancelled_at
        text cancellation_reason
        timestamptz created_at
        timestamptz updated_at
    }

    web_order_items {
        uuid id PK
        uuid web_order_id FK
        uuid product_id FK
        uuid product_unit_id FK
        uuid stock_pool_id FK
        varchar product_name_snapshot
        varchar unit_name_snapshot
        numeric qty
        numeric deduction_qty_snapshot
        numeric base_qty_required
        bigint unit_price_snapshot
        bigint line_subtotal
        numeric avg_unit_cost_snapshot
        bigint line_cost_total
    }

    payments {
        uuid id PK
        uuid sale_id FK
        uuid web_order_id FK
        uuid sale_return_id FK
        varchar direction
        varchar method
        varchar status
        bigint amount
        bigint tendered_amount
        bigint change_amount
        varchar external_reference
        text note
        uuid recorded_by FK
        uuid verified_by FK
        timestamptz paid_at
        timestamptz cancelled_at
        timestamptz created_at
    }

    idempotency_records {
        uuid id PK
        varchar scope
        varchar actor_scope
        varchar idempotency_key
        char request_hash
        varchar status
        int response_status_code
        jsonb response_body
        varchar resource_type
        uuid resource_id
        timestamptz locked_until
        timestamptz created_at
        timestamptz updated_at
        timestamptz expires_at
    }

    audit_logs {
        uuid id PK
        uuid actor_id FK
        varchar actor_role
        uuid device_id FK
        varchar action
        varchar entity_type
        uuid entity_id
        jsonb before_data
        jsonb after_data
        jsonb metadata
        timestamptz created_at
    }

    users ||--o{ refresh_tokens : "memiliki"
    devices ||--o{ refresh_tokens : "mengikat"
    users ||--o{ devices : "mendaftarkan/menyetujui"

    categories ||--o{ products : "mengelompokkan"
    products ||--o{ stock_pools : "memiliki"
    products ||--o{ product_units : "dijual dalam"
    stock_pools ||--o{ product_units : "composite FK (pool, product)"
    product_units ||--o{ product_codes : "diidentifikasi"
    product_units ||--o{ price_histories : "mencatat perubahan"

    stock_pools ||--o{ stock_movements : "ledger (pool_seq)"
    products ||--o{ package_breaks : "dipecah"
    stock_pools ||--o{ package_breaks : "composite FK (src/dst, product)"

    purchases ||--o{ purchase_items : "berisi"
    stock_pools ||--o{ purchase_items : "composite FK (pool, product)"
    product_units ||--o{ purchase_items : "opsional composite FK"

    users ||--o{ sales : "kasir"
    devices ||--o{ sales : "perangkat"
    sales ||--o{ sale_items : "berisi"
    product_units ||--o{ sale_items : "composite FK (unit, product, pool)"

    sales ||--o{ sale_returns : "dikoreksi"
    sale_returns ||--o{ sale_return_items : "composite FK (return, sale)"
    sale_items ||--o{ sale_return_items : "composite FK (item, sale)"

    web_orders ||--o{ web_order_items : "berisi"
    product_units ||--o{ web_order_items : "composite FK (unit, product, pool)"

    sales ||--o{ payments : "IN ledger"
    web_orders ||--o{ payments : "IN/OUT ledger"
    sale_returns ||--o{ payments : "OUT refund ledger"

    users ||--o{ audit_logs : "melakukan"
    devices ||--o{ audit_logs : "dari"
```

---

## 3. Integritas Referensial Kuat (Composite Foreign Keys PostgreSQL)

Untuk mencegah inkonsistensi relasi lintas produk/pool bahkan jika data diubah langsung di level SQL, skema menerapkan **Composite Unique Key + Composite Foreign Key** (bukan hanya validasi aplikasi):

### 3.1 Anchor Composite Unique Keys pada Tabel Induk
```sql
-- Pada stock_pools:
ALTER TABLE stock_pools
  ADD CONSTRAINT uq_stock_pools_id_product UNIQUE (id, product_id);

-- Pada product_units:
ALTER TABLE product_units
  ADD CONSTRAINT uq_product_units_id_product_pool UNIQUE (id, product_id, stock_pool_id);

-- Pada sales & sale_returns (mencegah retur merujuk item transaksi lain):
ALTER TABLE sale_items
  ADD CONSTRAINT uq_sale_items_id_sale UNIQUE (id, sale_id);

ALTER TABLE sale_returns
  ADD CONSTRAINT uq_sale_returns_id_sale UNIQUE (id, sale_id);
```

### 3.2 Matriks Penerapan Composite Foreign Key

| Tabel Anak | Constraint Composite FK | Invarian yang Dijamin PostgreSQL |
|---|---|---|
| `product_units` | `FOREIGN KEY (stock_pool_id, product_id) REFERENCES stock_pools (id, product_id) ON DELETE RESTRICT ON UPDATE RESTRICT` | `product_units.product_id` **selalu identik** dengan `stock_pools.product_id`. |
| `sale_items` | `FOREIGN KEY (product_unit_id, product_id, stock_pool_id) REFERENCES product_units (id, product_id, stock_pool_id) ON DELETE RESTRICT ON UPDATE RESTRICT` | Setiap item penjualan pasti cocok dengan pasangan `(product_unit, product, stock_pool)` yang sah. |
| `web_order_items` | `FOREIGN KEY (product_unit_id, product_id, stock_pool_id) REFERENCES product_units (id, product_id, stock_pool_id) ON DELETE RESTRICT ON UPDATE RESTRICT` | Setiap item pesanan website pasti cocok dengan pasangan `(product_unit, product, stock_pool)` yang sah. |
| `purchase_items` | 1) `FOREIGN KEY (stock_pool_id, product_id) REFERENCES stock_pools (id, product_id) ON DELETE RESTRICT`<br>2) `FOREIGN KEY (product_unit_id, product_id, stock_pool_id) REFERENCES product_units (id, product_id, stock_pool_id) ON DELETE RESTRICT` *(default `MATCH SIMPLE`: dilewati hanya jika `product_unit_id IS NULL`; jika terisi wajib cocok penuh)* | Pembelian selalu merujuk `stock_pool` milik `product_id` yang tepat, dan bila `product_unit_id` diisi wajib konsisten dengan keduanya. |
| `package_breaks` | 1) `FOREIGN KEY (source_pool_id, product_id) REFERENCES stock_pools (id, product_id) ON DELETE RESTRICT`<br>2) `FOREIGN KEY (target_pool_id, product_id) REFERENCES stock_pools (id, product_id) ON DELETE RESTRICT`<br>3) `CHECK (source_pool_id <> target_pool_id)` | Pemecahan kemasan **hanya** dapat menghubungkan dua stock pool berbeda dari **produk yang sama**. |
| `sale_return_items` | 1) `FOREIGN KEY (sale_return_id, sale_id) REFERENCES sale_returns (id, sale_id) ON DELETE RESTRICT`<br>2) `FOREIGN KEY (sale_item_id, sale_id) REFERENCES sale_items (id, sale_id) ON DELETE RESTRICT` | Item retur tidak mungkin merujuk `sale_item` milik transaksi `sale` yang berbeda. |

*(Implikasi operasional: karena `ON UPDATE RESTRICT`, sebuah `product_unit` yang sudah pernah dipakai transaksi tidak dapat dipindah ke `stock_pool` lain — Owner menonaktifkan unit lama dan membuat unit baru.)*

---

## 4. Spesifikasi Detail Tabel, Constraint, dan Indeks

### 4.1 Konfigurasi, Akun & Perangkat

#### `store_settings` (Singleton)
- `singleton_guard BOOLEAN NOT NULL DEFAULT true UNIQUE CHECK (singleton_guard = true)`.
- `CHECK (max_active_pos_devices >= 1)` — nilai awal `5`.
- `price_override_policy_mode VARCHAR(32) NULL` — nilai operasional v1 adalah `'OWNER_PIN'` (`OPEN-02 DECIDED`; tanpa remote approval di v1). *(Pada migrasi Batch 1 Fase 1 kolom ini dibuat nullable dan bernilai `NULL` saat bootstrap; inisialisasi nilai awal `'OWNER_PIN'` diterapkan pada Fase 2.)*
- `max_cashier_discount_pct NUMERIC(5,2) NULL` dengan `CHECK (max_cashier_discount_pct IS NULL OR (max_cashier_discount_pct >= 0 AND max_cashier_discount_pct <= 100))` — ambang batas diskon kasir tanpa persetujuan Owner dengan nilai awal **`5.00`** (`5%`, `OPEN-03 DECIDED`) yang dapat diubah Owner melalui `PATCH /api/v1/settings`. *(Pada migrasi Batch 1 Fase 1 kolom ini bernilai awal `NULL`; nilai awal `5.00` diinisialisasi pada Fase 2 tanpa mengubah migrasi Batch 1 historis.)*
- `max_cashier_discount_amount BIGINT NULL` dengan `CHECK (max_cashier_discount_amount IS NULL OR max_cashier_discount_amount >= 0)` — opsional, tetap `NULL` pada kebijakan baseline v1 (yang berbasis persentase 5%).
- Kolom profil & struk: `store_name`, `address`, `phone`, `whatsapp`, `opening_hours`, `map_url`, `map_embed_url`, `receipt_header`, `receipt_footer`, `timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Makassar'`, `updated_by UUID REFERENCES users(id)`.

#### `users`
- `username VARCHAR(64) NOT NULL UNIQUE` (lowercase).
- `role VARCHAR(16) NOT NULL CHECK (role IN ('OWNER', 'CASHIER'))`.
- `password_hash VARCHAR(255) NOT NULL` (Argon2id).
- `pin_hash VARCHAR(255) NULL` — **Argon2id hash untuk PIN persetujuan 6 digit khusus `OWNER` (`OPEN-02 DECIDED`)**. Sesuai implementasi Tahap 5 (`bootstrap:owner`), nilai awal adalah `NULL` hingga Owner mengatur PIN secara aman melalui endpoint terautentikasi. Kolom ini tetap `NULL` untuk akun `CASHIER`.
- Indeks: `idx_users_role_active (role, is_active)`.

#### `devices`
- `device_identifier UUID NOT NULL UNIQUE` (UUID v4 acak buatan aplikasi dari Android Keystore).
- `platform VARCHAR(16) NOT NULL DEFAULT 'ANDROID' CHECK (platform IN ('ANDROID'))`.
- `status VARCHAR(16) NOT NULL CHECK (status IN ('PENDING', 'ACTIVE', 'REVOKED'))`.
- Indeks: `idx_devices_active_partial (status) WHERE status = 'ACTIVE'`.
- Concurrency aktivasi: mengunci `store_settings FOR UPDATE`, lalu memverifikasi `COUNT(*) WHERE status = 'ACTIVE' < max_active_pos_devices`.

#### `refresh_tokens`
- `token_hash CHAR(64) NOT NULL UNIQUE` (SHA-256), `user_id` FK, `device_id` FK nullable.
- Indeks: `idx_refresh_tokens_user_device_active (user_id, device_id) WHERE revoked_at IS NULL`, `idx_refresh_tokens_expires (expires_at)`.

---

### 4.2 Katalog, Multi-Satuan, Kode & Riwayat Harga

#### `categories` & `products`
- `categories`: `slug UNIQUE`, indeks `idx_categories_active_sort (is_active, sort_order)`.
- `products`: `sku UNIQUE`, `slug UNIQUE`, `stock_mode CHECK (stock_mode IN ('SHARED', 'SEPARATE'))`, `category_id` FK `ON DELETE RESTRICT`.
- Indeks `products`: `idx_products_category_active (category_id, is_active)`, `idx_products_featured (is_featured) WHERE is_active = true`, `idx_products_name_trgm` (`GIN` + `pg_trgm`).

#### `stock_pools`
- `on_hand_qty NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (on_hand_qty >= 0)`.
- `reserved_qty NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0 AND reserved_qty <= on_hand_qty)`.
- `min_stock_qty NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (min_stock_qty >= 0)`.
- `target_stock_qty NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (target_stock_qty >= min_stock_qty)`.
- `avg_unit_cost NUMERIC(16,4) NOT NULL DEFAULT 0 CHECK (avg_unit_cost >= 0)`.
- `last_movement_seq BIGINT NOT NULL DEFAULT 0 CHECK (last_movement_seq >= 0)` (counter urut monolitik per pool untuk rekonsiliasi ledger).
- `UNIQUE (product_id, name)` dan `UNIQUE (id, product_id)`.
- Indeks: `idx_stock_pools_product (product_id)`, `idx_stock_pools_low_stock ((on_hand_qty - reserved_qty), min_stock_qty) WHERE is_active = true`.

#### `product_units`, `product_codes` & `price_histories`
- `product_units`: `deduction_qty > 0`, `sell_price > 0`, `original_price IS NULL OR original_price > sell_price`, composite FK `(stock_pool_id, product_id) -> stock_pools(id, product_id)`, `UNIQUE (id, product_id, stock_pool_id)`, partial unique `uq_product_units_default_web (product_id) WHERE is_default_web_unit = true`.
- `product_codes`: `code_type IN ('FACTORY_BARCODE', 'INTERNAL_QR')`, partial unique **`uq_product_codes_active_code UNIQUE (code) WHERE is_active = true`**.
- `price_histories`: append-only, indeks `idx_price_histories_unit_created (product_unit_id, created_at DESC)`.

---

### 4.3 Inventaris, Ledger Mutasi Stok, Pecah Kemasan & Pembelian

#### `stock_movements` (Append-Only Ledger)
- `pool_seq BIGINT NOT NULL CHECK (pool_seq >= 1)` + **`UNIQUE (stock_pool_id, pool_seq)`**.
- `movement_type CHECK (... IN ('OPENING_BALANCE', 'PURCHASE_IN', 'SALE_OUT', 'SALE_RETURN_IN', 'PACKAGE_BREAK_OUT', 'PACKAGE_BREAK_IN', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'WEB_ORDER_RESERVE', 'WEB_ORDER_RELEASE', 'WEB_ORDER_FULFILL'))`.
- `CHECK (on_hand_after = on_hand_before + qty_delta AND on_hand_after >= 0)`.
- `CHECK (reserved_after = reserved_before + reserved_delta AND reserved_after >= 0 AND reserved_after <= on_hand_after)`.
- `reference_type CHECK (... IN ('OPENING', 'PURCHASE', 'SALE', 'SALE_RETURN', 'PACKAGE_BREAK', 'ADJUSTMENT', 'WEB_ORDER'))`.
- Indeks: `idx_stock_movements_pool_seq (stock_pool_id, pool_seq DESC)`, `idx_stock_movements_pool_time (stock_pool_id, created_at DESC)`, `idx_stock_movements_ref (reference_type, reference_id)`.

#### `package_breaks`, `purchases` & `purchase_items`
- `package_breaks`: composite FK ganda ke `stock_pools`, `CHECK (source_pool_id <> target_pool_id)`, `CHECK (source_qty_deducted > 0 AND conversion_factor > 0 AND target_qty_added = ROUND(source_qty_deducted * conversion_factor, 3))`.
- `purchases`: `purchase_number UNIQUE`, `status IN ('DRAFT', 'RECEIVED', 'CANCELLED')`, `total_cost >= 0`.
- `purchase_items`: `product_id NOT NULL`, composite FK ke `stock_pools` dan opsional ke `product_units`, `qty_received > 0`, `base_qty_added > 0`, `line_total_cost >= 0`, `unit_cost_per_base >= 0`.

---

### 4.4 Penjualan POS, Retur, Pesanan Website & Ledger Pembayaran

#### `sales` & `sale_items`
- **`sales` tidak memiliki kolom `idempotency_key`** (idempotency dipusatkan di `idempotency_records`) dan tidak menduplikasi `paid_amount`/`change_amount` (arus uang berada di `payments`).
- `sales.status CHECK (... IN ('COMPLETED', 'PARTIALLY_RETURNED', 'FULLY_RETURNED', 'REVERSED'))`.
- `sales.payment_status VARCHAR(24) NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'partially_refunded', 'refunded'))` *(POS wajib lunas saat dibuat sehingga dimulai dari `paid`, tidak mengenal `unpaid`/`partially_paid`)*.
- `sale_items`: composite FK `(product_unit_id, product_id, stock_pool_id) -> product_units`, `UNIQUE (id, sale_id)`, `CHECK (NOT is_price_overridden OR LENGTH(TRIM(COALESCE(override_reason, ''))) > 0)`. Bila override memerlukan persetujuan Owner (`OPEN-02`/`OPEN-03`), mencatat `override_approved_by` (`OWNER`), `override_approved_at`, dan `override_approval_method = 'OWNER_PIN'`.
- Indeks: `idx_sales_completed_at (completed_at DESC)`, `idx_sales_cashier_time (cashier_id, completed_at DESC)`, `idx_sales_device_time (device_id, completed_at DESC)`, `idx_sale_items_sale (sale_id)`, `idx_sale_items_product (product_id, product_unit_id)`.

#### `sale_returns` & `sale_return_items`
- **`sale_returns` tidak memiliki kolom `refund_method`** (metode & realisasi refund tercatat pada `payments` dengan `direction = 'OUT'`, `sale_return_id`).
- `sale_returns`: `return_number UNIQUE`, `return_type IN ('PARTIAL_RETURN', 'FULL_RETURN', 'REVERSAL')`, `total_refund_amount >= 0`, `authorized_by` FK `users(id)` (wajib `OWNER`), `UNIQUE (id, sale_id)`. Validasi jendela waktu (`REVERSAL` di hari operasional `Asia/Makassar` yang sama; retur barang kemasan maks 2 × 24 jam) dan aturan kesesuaian metode refund (`OPEN-04 DECIDED`) ditegakkan di backend pada transaksi retur.
- `sale_return_items`: composite FK ke `sale_returns (id, sale_id)` dan `sale_items (id, sale_id)`, `restock_condition IN ('GOOD_RESTOCK', 'DAMAGED_NO_RESTOCK')` (`GOOD_RESTOCK` mengembalikan ke stok layak jual via `SALE_RETURN_IN`; `DAMAGED_NO_RESTOCK` tidak menambah `stock_pools.on_hand_qty`).

#### `web_orders` & `web_order_items`
- **`web_orders` tidak memiliki kolom `idempotency_key`** (idempotency dipusatkan di `idempotency_records`).
- `order_status CHECK (... IN ('baru', 'diproses', 'siap_diambil', 'selesai', 'dibatalkan'))`.
- `payment_status VARCHAR(24) NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partially_paid', 'paid', 'partially_refunded', 'refunded'))` *(aturan status pembayaran Website terpisah dari POS; pada v1 akumulasi `payments` `IN/COMPLETED` dibatasi `<= web_orders.total_amount` dengan lock `SELECT ... FROM web_orders FOR UPDATE` sehingga `paid` tercapai tepat saat `total_paid = web_orders.total_amount`)*.
- **Aturan Cost Snapshot pada `web_orders` & `web_order_items`:**
  - `web_orders.total_cost_amount BIGINT NULL`, `gross_profit_estimate BIGINT NULL`.
  - `web_order_items.avg_unit_cost_snapshot NUMERIC(16,4) NULL`, `line_cost_total BIGINT NULL`.
  - `CHECK ((order_status = 'selesai' AND total_cost_amount IS NOT NULL AND gross_profit_estimate IS NOT NULL) OR (order_status <> 'selesai' AND total_cost_amount IS NULL AND gross_profit_estimate IS NULL))`.
  - Saat `WEB_ORDER_FULFILL` (`siap_diambil -> selesai`), backend mengisi `avg_unit_cost_snapshot`, `line_cost_total`, `total_cost_amount`, dan `gross_profit_estimate` secara atomik dalam transaksi pengurangan stok.
- Indeks: `idx_web_orders_status_created (order_status, created_at DESC)`, `idx_web_orders_payment_status (payment_status, created_at DESC)`, `idx_web_orders_active_reserved (order_status) WHERE stock_reserved = true`, `idx_web_orders_phone (customer_phone)`.

#### `payments` (Single Cash-Flow Ledger)
- `direction VARCHAR(8) NOT NULL CHECK (direction IN ('IN', 'OUT'))`.
- `method VARCHAR(24) NOT NULL CHECK (method IN ('CASH', 'BANK_TRANSFER', 'QRIS_MANUAL'))`.
- `status VARCHAR(16) NOT NULL CHECK (status IN ('PENDING', 'COMPLETED', 'CANCELLED'))`.
- `amount BIGINT NOT NULL CHECK (amount > 0)`.
- `tendered_amount BIGINT NULL`, `change_amount BIGINT NOT NULL DEFAULT 0`.
- **Constraint Konsistensi Ledger:**
  1. Tepat satu pemilik entitas:
     `CHECK ((sale_id IS NOT NULL)::int + (web_order_id IS NOT NULL)::int + (sale_return_id IS NOT NULL)::int = 1)`
  2. Arah arus uang sesuai entitas:
     `CHECK ((direction = 'IN' AND (sale_id IS NOT NULL OR web_order_id IS NOT NULL)) OR (direction = 'OUT' AND (sale_return_id IS NOT NULL OR web_order_id IS NOT NULL)))`
  3. Aturan tunai & kembalian:
     `CHECK ((method = 'CASH' AND direction = 'IN' AND tendered_amount IS NOT NULL AND tendered_amount >= amount AND change_amount = tendered_amount - amount) OR (NOT (method = 'CASH' AND direction = 'IN') AND tendered_amount IS NULL AND change_amount = 0))`
  4. Timestamp status:
     `CHECK ((status = 'COMPLETED' AND paid_at IS NOT NULL AND cancelled_at IS NULL) OR (status = 'CANCELLED' AND cancelled_at IS NOT NULL AND paid_at IS NULL) OR (status = 'PENDING' AND paid_at IS NULL AND cancelled_at IS NULL))`
- Indeks: `idx_payments_sale (sale_id)`, `idx_payments_web_order (web_order_id)`, `idx_payments_sale_return (sale_return_id)`, `idx_payments_ledger_time (status, direction, method, paid_at DESC)`.

---

### 4.5 Idempotency & Audit Log

#### `idempotency_records` (Satu-Satunya Sumber Kebenaran Idempotency)
- `UNIQUE (scope, actor_scope, idempotency_key)`.
- **`scope VARCHAR(100) NOT NULL`:** Identitas operasi stabil yang dibentuk backend dari HTTP method + template rute/jenis operasi (mis. `POST:/api/v1/pos/sales`, `PATCH:/api/v1/web-orders/:id/status`), bukan URL dengan ID konkret.
- **`actor_scope VARCHAR(128) NOT NULL`:** Ditetapkan sepenuhnya oleh backend (`user:<UUID>` untuk request terautentikasi; `public:web-order` untuk pembuatan pesanan website publik; **tidak pernah** berasal dari input client maupun IP address).
- `status VARCHAR(16) NOT NULL CHECK (status IN ('PROCESSING', 'COMPLETED'))`.
- `resource_type VARCHAR(32) NULL CHECK (resource_type IS NULL OR resource_type IN ('SALE', 'SALE_RETURN', 'WEB_ORDER', 'STOCK_OPENING', 'STOCK_ADJUSTMENT', 'PACKAGE_BREAK', 'PURCHASE', 'PAYMENT'))` *(mencakup pula `PATCH /api/v1/web-orders/:id/status` memakai `'WEB_ORDER'` tanpa menambah tipe baru)*.
- `locked_until TIMESTAMPTZ NOT NULL` (lease untuk recovery crash).
- `CHECK ((status = 'COMPLETED' AND response_status_code IS NOT NULL AND response_body IS NOT NULL AND resource_type IS NOT NULL AND resource_id IS NOT NULL) OR (status = 'PROCESSING'))`.
- Indeks: `idx_idempotency_expires (expires_at)`, `idx_idempotency_processing_lease (locked_until) WHERE status = 'PROCESSING'`.

#### `owner_approval_token_consumptions` (Migration `0002` — Persistent Single-Use Approval Token)
- `jti UUID PRIMARY KEY` — menjamin setiap `approvalToken` hanya dapat dikonsumsi tepat satu kali secara atomik di dalam transaksi checkout POS (`INSERT ... ON CONFLICT (jti) DO NOTHING`), aman terhadap restart API, multi-instance, dan dua checkout paralel.
- Kolom konteks (tanpa menyimpan PIN plaintext, hash PIN, atau JWT mentah): `approver_id` FK `users(id)`, `cashier_id` FK `users(id)`, `device_id` FK `devices(id)`, `product_unit_id` FK `product_units(id)`, `final_unit_price BIGINT CHECK (> 0)`, `sale_id` FK `sales(id)` nullable (diisi pada transaksi checkout yang sama), `consumed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `expires_at TIMESTAMPTZ NOT NULL`.
- Indeks: `idx_owner_approval_consumptions_expires (expires_at)` (untuk cleanup terjadwal baris kedaluwarsa tanpa mengganggu transaksi aktif), `idx_owner_approval_consumptions_sale (sale_id)`.

#### `audit_logs`
- Append-only; indeks `idx_audit_logs_created (created_at DESC)`, `idx_audit_logs_entity (entity_type, entity_id, created_at DESC)`, `idx_audit_logs_actor (actor_id, created_at DESC)`, `idx_audit_logs_action (action, created_at DESC)`.

---

## 5. Strategi Locking, Concurrency & Rekonsiliasi Ledger

1. **Multi-kasir & POS vs Web Order:** Selalu mengunci `stock_pools` dengan `SELECT ... FROM stock_pools WHERE id = ANY($1) ORDER BY id ASC FOR UPDATE` (bebas deadlock). Untuk pencatatan maupun konfirmasi pembayaran pesanan website (`POST /web-orders/:id/payments` & `PATCH /payments/:id/confirm`), backend juga mengunci baris induk `SELECT ... FROM web_orders WHERE id = $1 FOR UPDATE` agar dua pembayaran bersamaan tidak melampaui `web_orders.total_amount`.
2. **Atomisitas `stock_pools` + `stock_movements`:** Di dalam transaksi yang sama setelah lock, setiap mutasi menaikkan `stock_pools.last_movement_seq = last_movement_seq + 1` dan menyisipkan baris `stock_movements` dengan `pool_seq = new_seq`.
3. **Query Rekonsiliasi Ledger Stok (Referensi SQL Fase 2):**
   - **Kasus Pool Baru (`stock_pools.last_movement_seq = 0`):**
     - Verifikasi `COUNT(m.*) = 0`, `stock_pools.on_hand_qty = 0`, `stock_pools.reserved_qty = 0`, `stock_pools.avg_unit_cost = 0`, serta `COALESCE(SUM(woi.base_qty_required), 0) = 0` untuk `web_orders` berstatus reservasi aktif.
   - **Kasus Pool Sudah Bermutasi (`stock_pools.last_movement_seq > 0`):**
     - **Check 1 (Aggregate vs Pool):**
       `stock_pools.on_hand_qty = SUM(m.qty_delta)` dan `stock_pools.reserved_qty = SUM(m.reserved_delta)`.
     - **Check 2 (Sequence Completeness & Gap Detection):**
       - `COUNT(m.*) = stock_pools.last_movement_seq`
       - `MIN(m.pool_seq) = 1`
       - `MAX(m.pool_seq) = stock_pools.last_movement_seq`
       - Untuk seluruh baris `pool_seq > 1`: `LAG(m.pool_seq) OVER (PARTITION BY m.stock_pool_id ORDER BY m.pool_seq) = m.pool_seq - 1`.
     - **Check 3 (Continuity Chain Saldo & Rantai Biaya Modal MWA):**
       - Untuk `pool_seq = 1`: `m.on_hand_before = 0`, `m.reserved_before = 0`, dan `m.avg_cost_before = 0`.
       - Untuk `pool_seq > 1`: `m.on_hand_before = LAG(m.on_hand_after)`, `m.reserved_before = LAG(m.reserved_after)`, dan **`m.avg_cost_before = LAG(m.avg_cost_after)`**.
       - Untuk baris terakhir (`m.pool_seq = stock_pools.last_movement_seq`): `m.on_hand_after = stock_pools.on_hand_qty`, `m.reserved_after = stock_pools.reserved_qty`, dan `m.avg_cost_after = stock_pools.avg_unit_cost`.
     - **Check 4 (Active Web Reservations):**
       `stock_pools.reserved_qty = COALESCE(SUM(woi.base_qty_required), 0)` untuk seluruh `web_orders` dengan `stock_reserved = true` (`order_status IN ('diproses', 'siap_diambil')`).

---

## 6. Catatan Retensi & Pertumbuhan Data (`OPEN-07`)

- Volume 1 toko sembako diperkirakan < 500 MB/tahun di PostgreSQL (di luar foto Object Storage).
- Rekomendasi retensi awal menunggu konfirmasi Owner:
  - `sales`, `sale_items`, `sale_returns`, `web_orders`, `payments`, `purchases`, `stock_movements`, `price_histories`, `audit_logs`: **retensi aktif minimal 3–5 tahun**.
  - `idempotency_records`, `refresh_tokens` expired/revoked, dan `owner_approval_token_consumptions` expired: dibersihkan berkala (`owner_approval_token_consumptions` setelah melewati `expires_at` + grace buffer; `idempotency_records` & `refresh_tokens` rekomendasi 30 hari).
