# Cahaya Maspul — Website Pelanggan & Panel Admin Owner (`apps/web`)

Website pelanggan dan panel admin Owner untuk operasional toko sembako **Cahaya Maspul**, dibangun
dengan Vue 3 + Vite + Pinia + Tailwind CSS v4 dan terintegrasi langsung ke backend NestJS REST API
(`/api/v1` di `apps/api`).

> **Status Integrasi (Fase 3 & Fase 6A):** Seluruh data operasional (profil toko, katalog
> multi-satuan, keranjang/validasi stok, pesanan website, autentikasi JWT + refresh cookie HttpOnly,
> inventaris, pembelian, transaksi POS & retur, pengguna, perangkat POS, pengaturan toko, **laporan
> Owner 7 tab**, dan **viewer audit log read-only**) bersumber langsung dari backend PostgreSQL.
> Login demo hardcoded `DEMO_ADMIN` telah dihapus; profil toko resmi (`PRD-11`) dan ekspor PDF/XLSX
> (`PRD-10`) masih menunggu keputusan Owner.

## Teknologi

- Vue 3 Composition API (`<script setup>`), JavaScript (tanpa TypeScript/JSX)
- Vite
- Vue Router
- Pinia
- Tailwind CSS v4 (`@tailwindcss/vite`, token desain di `src/assets/styles/main.css`)
- Plus Jakarta Sans Variable (font lokal via `@fontsource-variable/plus-jakarta-sans`)
- Ikon lokal `@lucide/vue`
- ESLint + Oxlint + Prettier

## Prasyarat

- Node.js `^22.18.0` atau `>=24.12.0` (lihat `engines` di `package.json`)
- npm

## Instalasi & Menjalankan

```sh
npm install      # pasang dependency
npm run dev      # jalankan dev server (http://localhost:5173)
npm run build    # build produksi ke dist/
npm run preview  # pratinjau hasil build
```

Jika folder proyek berada di mount FUSE (mis. `/mnt/shared`) dan `npm run` gagal dengan
`node_modules/.bin/...: Permission denied`, jalankan bin Node langsung:

```sh
node node_modules/vite/bin/vite.js          # dev server → http://localhost:5173
node node_modules/vite/bin/vite.js build    # build produksi
node node_modules/vite/bin/vite.js preview  # pratinjau build
```

Catatan presentasi lengkap (skenario demo, peta file, "tombol ini edit di mana") ada di
[`CATATAN_PRESENTASI.md`](./CATATAN_PRESENTASI.md).

Lint dan format:

```sh
npm run lint     # oxlint + eslint (--fix)
npm run format   # prettier
```

## Konfigurasi API & Autentikasi Admin

Atur base URL API melalui `.env` (lihat `.env.example`, default lokal `http://127.0.0.1:3000/api/v1`).

- Login `/admin/login` memanggil `POST /api/v1/auth/login` (`clientType: "WEB_ADMIN"`) dengan cookie
  refresh token `HttpOnly` (`credentials: "include"`), tanpa menyimpan refresh token atau password
  di `LocalStorage`.
- Hanya akun **`OWNER`** yang diizinkan mengakses panel admin (ditegakkan oleh backend RBAC dan
  route guard Vue Router). Akun `OWNER` pertama dibuat lewat CLI `npm run bootstrap:owner` di
  `apps/api`.
- Pemformatan tanggal & filter laporan mengikuti zona waktu **`Asia/Makassar` (WITA)**.

## Rute

| Pelanggan                  | Admin Owner (`/admin/*`)                   |
| -------------------------- | ------------------------------------------ |
| `/` Beranda                | `/admin/login` Login Owner                 |
| `/katalog` Katalog         | `/admin/dashboard` Ringkasan Operasional   |
| `/produk/:id` Detail       | `/admin/produk` Produk, Satuan & Foto      |
| `/keranjang` Keranjang     | `/admin/inventaris` Stok, Pecah Kemasan & Opname |
| `/pemesanan` Checkout      | `/admin/pembelian` Pembelian & Barang Masuk |
| `/tentang-kami` Tentang    | `/admin/pesanan` Pesanan Website & Pembayaran |
| `*` Halaman 404            | `/admin/transaksi-pos` Riwayat POS & Retur |
|                            | `/admin/laporan` Laporan & Valuasi (7 Tab) |
|                            | `/admin/audit-log` Audit Log (Read-Only)   |
|                            | `/admin/pengguna-perangkat` Kasir & Perangkat POS |
|                            | `/admin/pengaturan` Profil Toko, Kuota & PIN Owner |

## Fitur

### Pelanggan

- **Beranda**: hero (foto bahan dapur lokal), 6 kartu kategori (tautan ke katalog terfilter),
  4 produk unggulan, banner grosir, CTA.
- **Katalog**: pencarian, filter 6 kategori resmi, urutan (populer, nama A–Z/Z–A, harga
  terendah/tertinggi), "Muat Lebih Banyak" (4 produk per halaman), reset filter; filter
  tersimpan di query URL.
- **Detail produk**: foto, harga (harga asli bila promo), status stok, deskripsi, metadata,
  stepper jumlah, tambah ke keranjang, produk terkait.
- **Keranjang**: daftar item, ubah kuantitas, hapus, kosongkan (konfirmasi), subtotal/total dihitung
  ulang, peringatan untuk produk tidak tersedia/nonaktif/stok habis/stok berkurang, tombol
  "Sesuaikan ke stok".
- **Pemesanan**: formulir nama/telepon/waktu ambil/catatan dengan validasi, ringkasan pesanan,
  pembuatan pesanan ke Order Store, modal sukses, tautan WhatsApp hanya jika nomor toko
  dikonfigurasi.

### Admin

- **Login/logout** simulasi.
- **Dashboard**: statistik produk (total, aktif, stok habis) dan pesanan per status resmi, daftar
  lima pesanan terbaru, aksi cepat.
- **Kelola Produk**: daftar (grid responsif), cari, filter kategori/status, tambah, edit,
  aktif/nonaktif (konfirmasi saat menonaktifkan), hapus (konfirmasi); validasi per field dan
  validasi akhir di Product Store.
- **Kelola Pesanan**: cari (ID/nama/telepon), filter status, ringkasan jumlah per status, detail
  pesanan (snapshot item, harga, subtotal, total), ubah status resmi (`baru`, `diproses`,
  `siap_diambil`, `selesai`, `dibatalkan`; `dibatalkan` meminta konfirmasi).

## Data & Persistensi

Semua data dummy berasal dari seed di `src/data/` dan disimpan ulang oleh store ke LocalStorage
dengan prefix `cahayamaspul:`:

| Key                          | Isi                                          |
| ---------------------------- | -------------------------------------------- |
| `cahayamaspul:products`      | Daftar produk (18 seed + hasil CRUD admin)   |
| `cahayamaspul:cart`          | Item keranjang `{ productId, qty }`          |
| `cahayamaspul:orders`        | Pesanan (4 seed + pesanan pelanggan)         |
| `cahayamaspul:admin-session` | Sesi admin `{ username, name }`              |

- **Harga** bersumber tunggal dari Product Store; keranjang hanya menyimpan `productId` dan `qty`.
- **Pesanan** menyimpan snapshot nama, harga, dan subtotal item saat dibuat. Mengubah harga produk
  atau status pesanan tidak mengubah snapshot riwayat.
- **Stok tidak berkurang otomatis** saat pesanan dibuat maupun saat status berubah.
- Menghapus produk tidak merusak riwayat pesanan; baris keranjang yang menunjuk produk terhapus
  ditandai "tidak tersedia" dan dapat dihapus.
- **Gambar produk**: 18 seed memakai `/images/products/prd-0xx.webp`. Saat memuat LocalStorage,
  produk lama dengan `image: null` diisi dari peta seed (`SEED_IMAGES` di `src/stores/products.js`);
  gambar yang sudah terisi tidak pernah ditimpa. Produk baru dari admin tanpa gambar tetap memakai
  placeholder "Foto belum tersedia".
- Semua angka rupiah diformat `formatRupiah` (`Intl.NumberFormat('id-ID')`, tanpa desimal).

## Struktur Folder

```text
public/
  favicon.svg               ikon situs SVG orisinal
  images/products/*.webp    18 foto produk (800×800)
  images/hero/hero-sembako.webp  foto hero Beranda (1400×1050)
src/
  assets/styles/main.css    Tailwind v4 + token warna/font
  components/
    admin/                  StatCard, QuickActions, ProductTable, ProductFormModal,
                            OrderTable, OrderDetailModal
    common/                 AppLogo, BaseButton, BaseModal, ConfirmDialog, FormField,
                            QtyStepper, StatusBadge, EmptyState, ProductImage,
                            InfoBanner, ToastHost
    customer/               HeroSection, CategoryCard, ProductCard, ProductGrid,
                            CatalogFilters, Breadcrumb, ProductInfo, RelatedProducts,
                            WholesaleBanner, CartItemRow, CartSummary, CheckoutForm,
                            OrderSummary, OrderSuccessModal
    layout/                 CustomerHeader, CustomerFooter, MobileMenu, AdminSidebar,
                            AdminTopbar
  composables/              useFormatRupiah, useWhatsApp, useToast
  data/                     store, categories, products, orderStatus, seedOrders
  layouts/                  CustomerLayout, AdminLayout
  router/index.js           rute + route guard admin
  stores/                   auth, products, orders, cart (Pinia)
  utils/                    storage, id, schemas, date
  views/
    admin/                  AdminLoginView, DashboardView,
                            ProductsManagementView, OrdersManagementView
    customer/               HomeView, CatalogView, ProductDetailView, CartView,
                            CheckoutView, AboutView
    NotFoundView.vue
ASSET_SOURCES.md            sumber, pembuat, dan lisensi seluruh aset visual
```

Catatan nama komponen umum: `QtyStepper`, `StatusBadge`, `ProductImage`, `ToastHost`, `BaseModal`,
`ConfirmDialog`, `MobileMenu`. Tidak ada komponen yang memakai elemen `<table>` sebagai layout
utama; daftar produk/pesanan admin memakai CSS Grid Tailwind.

## Aset Visual

- Foto produk & hero adalah foto berlisensi bebas (CC0 / CC BY / CC BY-SA) dari Wikimedia
  Commons/Unsplash/StockSnap/Flickr, sudah dipotong, dikecilkan, dan dikonversi ke WebP.
- Tidak ada hotlink atau permintaan gambar eksternal saat aplikasi berjalan; semua aset dilayani
  dari `public/images/` lokal.
- `public/favicon.svg` adalah ikon toko orisinal.
- Atribusi lengkap dan lisensi tiap file dicatat di [`ASSET_SOURCES.md`](./ASSET_SOURCES.md).
  Atribusi CC BY / CC BY-SA wajib dipertahankan bila proyek dipublikasikan.
- Foto toko di halaman Tentang Kami sengaja tetap placeholder ("Foto toko belum tersedia") karena
  belum ada foto resmi tempat usaha.

## Batasan Frontend-Only

- Tidak ada backend, API, database, upload file, atau pembayaran online.
- Autentikasi admin hanya simulasi; kredensial ada di source code dan sesi dapat disunting lewat
  developer tools. Jangan gunakan untuk data nyata.
- Data hanya bertahan di browser yang dipakai (LocalStorage); membersihkan data situs akan
  mengembalikan data ke seed.
- Nomor WhatsApp, alamat, telepon, jam buka, dan peta toko belum dikonfigurasi (`STORE_PROFILE`
  berisi `null`) sehingga tautan WhatsApp dan info operasional tidak ditampilkan.
- Foto produk bersifat generik sesuai jenis produk (beras, minyak, gula, bumbu, bahan dapur,
  minuman), bukan packshot kemasan retail bermerek.
- Halaman admin modul foto produk belum tersedia: produk baru dari admin selalu memakai
  placeholder gambar.

## Branding

Brand resmi: **Cahaya Maspul** — Toko Sembako. Palet hijau/emerald, mint, putih, krem; font
Plus Jakarta Sans Variable. Key LocalStorage memakai prefix `cahayamaspul:`.
