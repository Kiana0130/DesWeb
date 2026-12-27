# Catatan Belajar Presentasi — Cahaya Maspul

Panduan pribadi untuk presentasi tugas besar **Sistem Katalog dan Pemesanan Toko Sembako
"Cahaya Maspul"** (Vue 3 + Pinia + Vue Router + Tailwind CSS v4, frontend-only, LocalStorage).
Isinya: cara menjalankan, skenario demo, peta file, dan jawaban kalau ditanya "tombol/halaman ini
editnya di mana?".

---

## 1. Cara menjalankan proyek

Prasyarat: **Node.js `^22.18.0` atau `>=24.12.0`** (sesuai `engines` di `package.json`) dan npm.

```bash
cd "/mnt/shared/Semester 5/DESWEB/Tubes/DesWeb/DesWeb"   # folder proyek (yang ada package.json)
npm install        # pasang dependency (sekali saja)
npm run dev        # jalankan dev server → http://localhost:5173
```

> **Khusus mesin ini (folder di mount `/mnt/shared`):** `npm run dev` bisa gagal dengan
> `node_modules/.bin/vite: Permission denied` karena mount FUSE tidak mengizinkan eksekusi symlink.
> Pakai perintah ini sebagai gantinya (sudah diuji jalan):
>
> ```bash
> node node_modules/vite/bin/vite.js            # → http://localhost:5173
> node node_modules/vite/bin/vite.js --port 5174   # kalau 5173 terpakai
> ```
>
> Vite hanya listen di `localhost` (IPv6 `::1`), jadi buka **http://localhost:5173** (bukan
> `127.0.0.1`). Alternatif lain: salin folder proyek ke home directory (mis. `~/DesWeb`) agar
> `npm run dev` normal.

Perintah lain (di mesin ini ganti `npm run X` dengan `node node_modules/.../bin/...`):

| Perintah | Alternatif di mesin ini | Fungsi |
|---|---|---|
| `npm run build` | `node node_modules/vite/bin/vite.js build` | build produksi ke folder `dist/` |
| `npm run preview` | `node node_modules/vite/bin/vite.js preview` | pratinjau hasil build (`http://localhost:4173`) |
| `npm run lint` | `node node_modules/oxlint/bin/oxlint .` lalu `node node_modules/eslint/bin/eslint.js .` | Oxlint + ESLint |
| `npm run format` | `node node_modules/prettier/bin/prettier.cjs --write "src/**/*.{js,vue,css}"` | Prettier untuk `src/` |

**Akun admin demo** (halaman `http://localhost:5173/admin/login`):

- Username: `admin`
- Password: `admin123`
- Ada tombol **"Isi otomatis kredensial demo"** di kotak kredensial.

**Reset data ke kondisi awal (seed)** sebelum demo:
DevTools (F12) → tab **Application** → **Local Storage** → `http://localhost:5173` → hapus semua
key berawalan `cahayamaspul:` (atau klik kanan → Clear). Lalu refresh. Ini mengembalikan 18 produk,
4 pesanan seed, keranjang kosong, dan sesi admin logout.

Kalau port 5173 dipakai proses lain: `npm run dev -- --port 5174`.

---

## 2. Skenario demo (urutan yang disarankan, ±5–7 menit)

### A. Pelanggan (buka `/`)

1. **Beranda** — tunjukkan hero foto bahan dapur (lokal, `/images/hero/hero-sembako.webp`),
   6 kartu kategori, 4 produk unggulan, banner grosir, CTA.
2. **Kartu kategori "Beras"** → masuk `/katalog?kategori=beras` (filter lewat query URL).
3. **Katalog** — cari `minyak`, ganti urutan, klik "Muat Lebih Banyak" (12 → 18 kartu), reset.
4. **Detail produk** (klik kartu) — harga, stok, stepper jumlah, "Tambah ke Keranjang", produk
   terkait. Coba produk stok habis (`prd-013`, Baking Powder) → tombol nonaktif + badge "Stok Habis".
5. **Keranjang** (`/keranjang`) — ubah qty, hapus item, "Kosongkan keranjang" → muncul dialog
   konfirmasi.
6. **Pemesanan** (`/pemesanan`) — submit kosong → error validasi; isi nama + telepon, klik
   "Buat Pesanan" → modal sukses berisi nomor `ORD-025` dan total. Cek devtools: pesanan masuk
   `cahayamaspul:orders`, keranjang kosong.
7. **Tentang Kami** (`/tentang-kami`) — jelaskan sengaja pakai placeholder "Foto toko belum
   tersedia" dan "Informasi operasional belum tersedia" (tidak mengarang data toko).
8. **404** — buka `/ngawur` → halaman "Halaman tidak ditemukan".

### B. Admin

1. Buka `/admin/dashboard` saat belum login → **terlempar ke `/admin/login`** (route guard).
2. Login `admin` / `admin123` → masuk **Dashboard**: statistik 18 produk, 5 pesanan (termasuk
   `ORD-025` dari demo pelanggan tadi), 5 pesanan terbaru, aksi cepat.
3. **Kelola Produk** (`/admin/produk`):
   - Tambah produk (tombol "Tambah Produk") → isi form → simpan → muncul di daftar dengan
     placeholder gambar "Foto belum tersedia".
   - Edit produk → ubah harga → simpan. Lalu buka **Kelola Pesanan** dan tunjukkan pesanan lama
     yang memuat produk itu: harga di pesanan **tidak berubah** (snapshot).
   - Nonaktifkan produk → hilang dari katalog pelanggan; aktifkan lagi.
   - Hapus produk → dialog konfirmasi; riwayat pesanan tetap utuh.
4. **Kelola Pesanan** (`/admin/pesanan`): cari `ORD-025` / nama / telepon, filter status, klik
   "Lihat Detail" → ubah status `Pesanan Baru → Diproses` → simpan (toast). Coba pilih
   `Dibatalkan` → ada konfirmasi tambahan.
5. **Logout** (tombol di topbar) → kembali ke `/admin/login` dengan toast "Berhasil keluar";
   buka `/admin/pesanan` lagi → terlempar ke login.

---

## 3. Peta folder — "file ini ngurus apa?"

```text
src/
  main.js                 entry: buat app, Pinia, router, import main.css
  App.vue                 hanya <RouterView />
  router/index.js         semua rute + route guard admin (requiresAuth / guestOnly)
  assets/styles/main.css  Tailwind v4 + token warna (brand, forest, mint, cream) + font
  data/                   DATA DUMMY (sumber awal, tidak diubah saat runtime)
    store.js              STORE_PROFILE (nama toko, alamat/wa = null)
    categories.js         6 kategori resmi
    products.js           18 produk seed + path gambar
    orderStatus.js        5 status resmi (baru, diproses, siap_diambil, selesai, dibatalkan)
    seedOrders.js         4 pesanan seed (ORD-021..ORD-024)
  stores/                 PINIA — logika bisnis & persistensi LocalStorage
    products.js           CRUD produk, filter katalog, SEED_IMAGES/enrichment gambar
    orders.js             buat pesanan, ubah status, filter pesanan
    cart.js               keranjang (hanya simpan productId + qty), hitung subtotal
    auth.js               DEMO_ADMIN, login/logout, sesi admin
  utils/
    storage.js            baca/tulis localStorage prefix `cahayamaspul:`
    schemas.js            validasi payload produk (dipakai store + form)
    id.js, date.js        generator ID & format tanggal Indonesia
  composables/
    useFormatRupiah.js    format "Rp70.000"
    useToast.js           notifikasi global
    useWhatsApp.js        helper pesan/tautan WA (null kalau nomor belum diisi)
  layouts/                CustomerLayout (header+footer), AdminLayout (sidebar+topbar)
  components/
    common/               AppLogo, BaseButton, BaseModal, ConfirmDialog, FormField,
                          QtyStepper, StatusBadge, EmptyState, ProductImage, InfoBanner, ToastHost
    layout/               CustomerHeader, CustomerFooter, MobileMenu, AdminSidebar, AdminTopbar
    customer/             HeroSection, CategoryCard, ProductCard, ProductGrid, CatalogFilters,
                          Breadcrumb, ProductInfo, RelatedProducts, WholesaleBanner,
                          CartItemRow, CartSummary, CheckoutForm, OrderSummary, OrderSuccessModal
    admin/                StatCard, QuickActions, ProductTable, ProductFormModal,
                          OrderTable, OrderDetailModal
  views/
    customer/             HomeView, CatalogView, ProductDetailView, CartView,
                          CheckoutView, AboutView
    admin/                AdminLoginView, DashboardView, ProductsManagementView,
                          OrdersManagementView
    NotFoundView.vue
public/
  favicon.svg
  images/products/prd-001.webp … prd-018.webp   (foto produk lokal)
  images/hero/hero-sembako.webp                 (foto hero)
README.md                 panduan instalasi & fitur
ASSET_SOURCES.md          sumber + lisensi semua foto (wajib dipertahankan)
```

---

## 4. "Kalau ditanya tombol/halaman ini, editnya di mana?"

### Halaman & rute

| Halaman / URL | File utama | Baris |
|---|---|---|
| Daftar semua rute | `src/router/index.js` | 21–99 |
| Route guard (`/admin/*` wajib login) | `src/router/index.js` | baris 115–126 (`router.beforeEach`) |
| Beranda `/` | `src/views/customer/HomeView.vue` | — |
| Katalog `/katalog` | `src/views/customer/CatalogView.vue` | — |
| Detail `/produk/:id` | `src/views/customer/ProductDetailView.vue` | — |
| Keranjang `/keranjang` | `src/views/customer/CartView.vue` | — |
| Pemesanan `/pemesanan` | `src/views/customer/CheckoutView.vue` | — |
| Tentang Kami `/tentang-kami` | `src/views/customer/AboutView.vue` | — |
| 404 | `src/views/NotFoundView.vue` | — |
| Login admin `/admin/login` | `src/views/admin/AdminLoginView.vue` | — |
| Dashboard `/admin/dashboard` | `src/views/admin/DashboardView.vue` | — |
| Kelola Produk `/admin/produk` | `src/views/admin/ProductsManagementView.vue` | — |
| Kelola Pesanan `/admin/pesanan` | `src/views/admin/OrdersManagementView.vue` | — |

### Tombol & elemen penting

| Yang ditanya | Ada di file | Detail |
|---|---|---|
| Tombol **Tambah Produk** | `views/admin/ProductsManagementView.vue` | baris 175 (`data-testid="add-product"`, `@click="openAdd"`) → buka `ProductFormModal` (baris 292) |
| Tombol **Edit** (ikon pensil) di tabel produk | `components/admin/ProductTable.vue` | baris 106–108 `emit('edit', product)` → ditangkap `openEdit()` di `ProductsManagementView.vue` baris 88 |
| Tombol **Nonaktifkan/Aktifkan** | `ProductTable.vue` | baris 121–125 `emit('toggle')` → `handleToggleRequest`/`applyToggle` di `ProductsManagementView.vue` baris 125–153 |
| Tombol **Hapus** produk | `ProductTable.vue` | baris 139–141 `emit('delete')` → `askDelete`/`confirmDelete` baris 97–121 + `ConfirmDialog` baris 294 |
| Form **Tambah/Edit Produk** (semua field + validasi) | `components/admin/ProductFormModal.vue` | 459 baris; simpan → `emit('saved')` baris 227 |
| Field pencarian/filter produk admin | `ProductsManagementView.vue` | `onSearchInput` 66, `onCategoryChange` 74, `resetAll` 78 |
| Pencarian/filter pesanan admin | `OrdersManagementView.vue` | `onSearchInput` 43, `onStatusChange` 51, `resetFilters` 55 |
| Tombol **Lihat Detail** pesanan | `components/admin/OrderTable.vue` | baris 110 `emit('view', order)` → `openOrder` di `OrdersManagementView.vue` baris 59 → buka `OrderDetailModal` baris 190 |
| **Ubah status pesanan** | `components/admin/OrderDetailModal.vue` | select `#order-status-select` baris 162–178, tombol simpan `data-testid="order-status-save"` baris 185–187; opsi dari `src/data/orderStatus.js` |
| Konfirmasi **Batalkan pesanan** | `OrderDetailModal.vue` | baris ±195 (info saat pilih `dibatalkan`); `updateOrderStatus` di `stores/orders.js` baris 144 |
| Kartu statistik dashboard | `components/admin/StatCard.vue` + `views/admin/DashboardView.vue` | — |
| Aksi cepat dashboard | `components/admin/QuickActions.vue` | — |
| Tombol **Keluar/Logout** admin | `components/layout/AdminTopbar.vue` | memanggil `authStore.logout()` |
| Sidebar admin & tombol buka/tutup (mobile) | `components/layout/AdminSidebar.vue`, `AdminTopbar.vue` | — |
| Tombol **keranjang** + badge angka | `components/layout/CustomerHeader.vue` | baris 81–98 (`cart-count`, `cart-count-mobile`) |
| Tombol **menu mobile** (hamburger) | `CustomerHeader.vue` | baris 110–111 → `MobileMenu.vue` |
| Tombol **Tambah ke Keranjang** detail | `components/customer/ProductInfo.vue` + `views/customer/ProductDetailView.vue` | `ProductInfo` baris 161; sticky bar baris 188–201 (`sticky-add`) |
| Stepper jumlah (detail) | `components/common/QtyStepper.vue` | — |
| Baris keranjang: qty, hapus, sesuaikan stok | `components/customer/CartItemRow.vue` | hapus baris 124 (`cart-remove`), stepper baris 143, "Sesuaikan ke stok" baris 158 |
| Ringkasan total keranjang / pesanan | `components/customer/CartSummary.vue`, `OrderSummary.vue` | — |
| Form pemesanan (nama, telepon, waktu ambil, catatan) | `components/customer/CheckoutForm.vue` | `#checkout-name` 31, `#checkout-phone` 54, `#checkout-pickup` 79, `#checkout-note` 101 |
| Tombol **Buat Pesanan** | `views/customer/CheckoutView.vue` | baris 311 (`submit-order`), `createOrder` dipanggil baris 148 |
| Modal sukses pesanan | `components/customer/OrderSuccessModal.vue` | — |
| Dialog konfirmasi (hapus/kosongkan/batalkan) | `components/common/ConfirmDialog.vue` | dipakai di `ProductsManagementView.vue`, `CartView.vue`, `OrderDetailModal.vue` |
| Notifikasi toast | `components/common/ToastHost.vue` + `composables/useToast.js` | — |
| Hero beranda (gambar + fallback) | `components/customer/HeroSection.vue` | dipanggil `HomeView.vue` baris 18 |
| Kartu kategori beranda | `components/customer/CategoryCard.vue` | dipanggil `HomeView.vue` baris 40 |
| Kartu produk katalog | `components/customer/ProductCard.vue` | — |
| Filter katalog (search/kategori/sort) | `components/customer/CatalogFilters.vue` | — |
| Placeholder gambar produk | `components/common/ProductImage.vue` | tampil "Foto belum tersedia" bila `image` kosong |
| Logo & favicon | `components/common/AppLogo.vue`, `public/favicon.svg`, `index.html` | — |

### Data & teks

| Ingin mengubah | File |
|---|---|
| Nama toko, tagline, info operasional | `src/data/store.js` (`STORE_PROFILE`) |
| Daftar produk seed, harga, stok, deskripsi, gambar | `src/data/products.js` (18 produk) |
| Daftar kategori | `src/data/categories.js` (6 kategori) |
| Status pesanan resmi + label | `src/data/orderStatus.js` |
| Pesanan contoh awal | `src/data/seedOrders.js` (4 pesanan) |
| Username/password demo admin | `src/stores/auth.js` baris 11 (`DEMO_ADMIN`) — sengaja hardcoded, tidak disimpan ke LocalStorage |
| Key LocalStorage (`cahayamaspul:*`) | `src/utils/storage.js` |
| Warna brand, font | `src/assets/styles/main.css` (`@theme`) |
| Judul tab & meta | `index.html` (`<title>Cahaya Maspul · Toko Sembako</title>`, theme-color `#0e5a3d`) |
| Validasi form produk | `src/utils/schemas.js` |
| Pesan WhatsApp | `src/composables/useWhatsApp.js` |
| Format tanggal Indonesia | `src/utils/date.js` |

### Logika bisnis (kalau ditanya "prosesnya di mana?")

| Proses | File & fungsi |
|---|---|
| Ambil produk untuk katalog (filter + sort) | `stores/products.js` → `filteredProducts` (baris 100) |
| Tambah produk | `stores/products.js` → `addProduct()` (baris 151) |
| Edit produk | `stores/products.js` → `updateProduct()` (baris 176) |
| Hapus produk | `stores/products.js` → `deleteProduct()` (baris 202) |
| Aktif/nonaktif produk | `stores/products.js` → `toggleProductActive()` (baris 209) |
| Isi gambar seed untuk data lama | `stores/products.js` → `SEED_IMAGES` (baris 32) + `enrichWithSeedImages` (baris 34) |
| Tambah ke keranjang | `stores/cart.js` → `addToCart()` (baris 69) |
| Ubah qty / hapus / kosongkan | `stores/cart.js` → `updateQuantity()` 97, `removeFromCart()` 120, `clearCart()` 127 |
| Item keranjang bermasalah (produk dihapus/nonaktif/stok kurang) | `stores/cart.js` → `lineItems` (21), `unavailableLines` (55) |
| Buat pesanan (hitung total + snapshot) | `stores/orders.js` → `createOrder()` (baris 73) |
| Ubah status pesanan | `stores/orders.js` → `updateOrderStatus()` (baris 144) |
| Daftar pesanan terfilter admin | `stores/orders.js` → `filteredOrders` (baris 49) |
| Login/logout admin | `stores/auth.js` → `login()` (baris 46), `logout()` |
| Format rupiah | `composables/useFormatRupiah.js` |

---

## 5. Konsep yang mungkin ditanya dosen (jawaban singkat)

- **Kenapa Vue 3 Composition API?** Semua komponen memakai `<script setup>`, state reaktif dengan
  `ref`/`computed`, logika dipisah ke Pinia store dan composable. Tidak ada Options API.
- **Tailwind dipakai di mana?** Semua styling lewat utility class Tailwind v4 (plugin
  `@tailwindcss/vite`); token warna/font didefinisikan `@theme` di `src/assets/styles/main.css`.
- **Layout pakai Flexbox/Grid?** Ya, `flex`/`grid` Tailwind di seluruh halaman. Tidak ada elemen
  `<table>` sebagai layout; tabel admin (`ProductTable`, `OrderTable`) sebenarnya CSS Grid
  `grid-cols-…`.
- **Minimal 5 route?** Ada 12+ (7 pelanggan termasuk 404, 5 admin termasuk login + redirect).
- **Minimal 8 komponen?** Ada 40+ komponen `.vue` terpisah (common, layout, customer, admin, views).
- **Navbar berfungsi?** `CustomerHeader.vue` pakai `RouterLink` (Beranda, Katalog, Tentang Kami,
  Keranjang); menu mobile di `MobileMenu.vue`; admin pakai `AdminSidebar.vue`.
- **Interaktif?** Form login & form produk dengan validasi, pencarian/filter/sort katalog, stepper
  qty, keranjang, checkout, modal tambah/edit/detail, dialog konfirmasi, toast, drawer mobile.
- **State management?** 4 Pinia store: `auth`, `products`, `orders`, `cart`. Store membaca/menulis
  LocalStorage lewat `utils/storage.js`.
- **Kenapa harga konsisten?** Keranjang hanya menyimpan `{productId, qty}`; harga selalu diambil
  dari `productStore` saat render, jadi tidak ada harga ganda yang bisa berbeda.
- **Kenapa pesanan tidak ikut berubah saat produk diedit?** `createOrder()` menyimpan **snapshot**
  nama, harga, qty, subtotal tiap item + total di objek pesanan. Edit/hapus produk tidak menyentuh
  objek pesanan.
- **Kenapa stok tidak berkurang?** Keputusan desain: toko hanya menerima pesanan untuk diambil,
  admin memverifikasi stok manual; `createOrder()` dan `updateOrderStatus()` tidak mengubah stok.
- **Kalau produk dihapus tapi masih di keranjang?** `cart.lineItems` menandai baris sebagai tidak
  tersedia (`PRODUCT_NOT_FOUND`), keranjang menampilkan peringatan, stepper disembunyikan, tombol
  hapus tetap ada, dan tombol "Buat Pesanan" dinonaktifkan.
- **Gambar produk lama `image: null` di LocalStorage?** `loadProducts()` memanggil
  `enrichWithSeedImages()`: hanya mengisi yang kosong dari `SEED_IMAGES`, gambar yang sudah ada
  (termasuk setelan admin) tidak ditimpa.
- **Kenapa foto tidak diambil dari internet?** Semua aset di `public/images/` (WebP lokal, 800×800
  produk, 1400×1050 hero). Tidak ada URL eksternal saat runtime. Sumber & lisensi di
  `ASSET_SOURCES.md` (CC0/CC BY/CC BY-SA).
- **Login aman?** Tidak — ini simulasi frontend: kredensial hardcoded di `auth.js`, sesi di
  LocalStorage tanpa password, route guard hanya di sisi klien. Sudah ditulis jelas di README dan
  halaman login.
- **Responsif?** Diuji 375/768/1440 px; tanpa overflow horizontal. Di 375 sidebar admin jadi drawer
  (backdrop, tombol tutup, Escape, body scroll terkunci), modal dibatasi `100dvh` dengan body
  scroll, target sentuh 44 px (`h-11`).
- **Aksesibilitas?** Label `aria-label` pada tombol ikon, `aria-invalid` pada field invalid, dialog
  `role="dialog"` + tombol tutup `aria-label="Tutup dialog"`, toast `role="region" aria-label="Notifikasi"`,
  focus-visible ring brand, `alt` deskriptif pada gambar.
- **Kenapa tidak ada backend?** Batasan tugas: frontend-only, data dummy, LocalStorage. Tidak
  diklaim production-ready.

---

## 6. Tanya-jawab cepat saat presentasi

| Pertanyaan | Jawaban singkat |
|---|---|
| "Ini datanya dari database?" | Tidak, semua dummy di `src/data/` lalu disimpan Pinia ke LocalStorage browser. |
| "Kalau refresh datanya hilang?" | Tidak, tetap ada karena LocalStorage (`cahayamaspul:products`, `:cart`, `:orders`, `:admin-session`). |
| "Cara reset data?" | DevTools → Application → Local Storage → hapus key `cahayamaspul:*` → refresh. |
| "Harga promo diatur di mana?" | Field `originalPrice` di form produk (`ProductFormModal.vue`); validasi di `utils/schemas.js`. |
| "Status pesanan bisa apa saja?" | `baru`, `diproses`, `siap_diambil`, `selesai`, `dibatalkan` — `src/data/orderStatus.js`. |
| "Pesanan baru dari pelanggan statusnya apa?" | `baru` (`DEFAULT_ORDER_STATUS`). |
| "Kenapa ada 4 pesanan contoh?" | Seed `src/data/seedOrders.js` (`ORD-021`..`ORD-024`) supaya dashboard & daftar pesanan tidak kosong saat demo. |
| "Kalau mau ganti foto produk?" | Ganti file di `public/images/products/prd-0xx.webp` atau ubah field `image` di `products.js`. |
| "WhatsApp toko?" | Nomor di `STORE_PROFILE.whatsapp` masih `null`, jadi tautan `wa.me` tidak dibuat (tidak ada tautan palsu). |
| "Bisa buka admin langsung tanpa login?" | Tidak, guard di `router/index.js` mengarahkan ke `/admin/login`. |
| "Kenapa logo pakai ikon toko?" | Logo memakai ikon `Store` lokal dari `@lucide/vue` di `AppLogo.vue` + wordmark Cahaya Maspul; favicon SVG orisinal. |
| "Di mana logika total harga pesanan?" | `stores/orders.js` `createOrder()` menghitung subtotal & total, disimpan di objek pesanan. |

---

## 7. Batasan (sebutkan jujur kalau ditanya)

- Frontend-only: tanpa backend, API, database, pembayaran, atau upload foto.
- Login admin hanya simulasi (kredensial di source code).
- Data hanya di browser yang dipakai; tidak sinkron antarperangkat.
- Foto toko di Tentang Kami & produk baru dari admin memakai placeholder.
- Foto produk generik (bukan packshot kemasan bermerek); atribusi lisensi ada di `ASSET_SOURCES.md`.
- Alamat, telepon, WhatsApp, jam buka, peta masih `null` (tidak mengarang info toko).

---

## 8. Troubleshooting cepat sebelum/saat demo

- **`npm run dev` gagal "unsupported engine"** → naikkan Node ke 22.18+ / 24.12+.
- **Halaman admin selalu kembali ke login** → wajar kalau belum login / sesi dihapus; login `admin` / `admin123`.
- **Data demo terlihat "aneh" (produk/harga berubah)** → reset LocalStorage (`cahayamaspul:*`), refresh.
- **Gambar tidak muncul** → pastikan `public/images/...` ada dan dev server dijalankan dari folder yang
  berisi `package.json`.
- **`node node_modules/...` dipakai kalau `npm run` bermasalah di mount FUSE**:
  `node node_modules/vite/bin/vite.js` untuk dev, `node node_modules/vite/bin/vite.js build` untuk
  build (opsional, hanya catatan lingkungan).
