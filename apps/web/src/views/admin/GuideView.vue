<script setup>
import { RouterLink } from 'vue-router'
import {
  BookOpen,
  Boxes,
  ClipboardList,
  FolderTree,
  Package,
  Printer,
  Search,
  ShoppingBasket,
} from '@lucide/vue'

const categoryExamples = [
  { name: 'Sembako & Beras', sample: 'Beras 5/10/20/25 kg (Darmi, Sawah Hijau), gula pasir, minyak Bimoli, tepung' },
  { name: 'Telur', sample: 'Telur ayam per butir, 1/2 rak (15 butir), 1 rak (30 butir)' },
  { name: 'Mie & Makanan Instan', sample: 'Indomie, Mie Sedaap, EkoMie, pop mie (satuan & dus 40)' },
  { name: 'Minuman & Air Galon', sample: 'Aqua, Le Minerale, Teh Gelas, Festa, sirup, minuman botol (satuan & dus 24)' },
  { name: 'Kopi, Teh & Susu', sample: 'Kopi sachet/renteng, teh celup, susu kaleng & UHT' },
  { name: 'Biskuit, Wafer & Snack', sample: 'Roma Kelapa, Oreo, Nabati, wafer box, keripik & jajan warung' },
  { name: 'Bumbu & Saus', sample: 'Kecap, saus sambal, Royco/Masako, Sajiku, garam, micin' },
  { name: 'Roti & Kue', sample: 'Roti tawar, roti bungkus, kue kering' },
  { name: 'Sabun, Popok & Kebersihan', sample: 'MamyPoko, pembalut, sabun mandi, deterjen, sampo, pasta gigi' },
  { name: 'Plastik, Thinwall & Kemasan', sample: 'Thinwall 500/650/2000 ml, kantong kresek, gelas cup, mika, sendok plastik' },
  { name: 'Rokok & Korek', sample: 'Rokok bungkus & slop (10 bungkus), korek api (otomatis tersembunyi di website)' },
  { name: 'Lainnya', sample: 'Mainan gantung, alat tulis, barang umum lainnya' },
]
</script>

<template>
  <div class="space-y-6">
    <div class="rounded-2xl border border-brand-200 bg-mint-50 p-5">
      <div class="flex items-start gap-3">
        <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-forest-700 text-white">
          <BookOpen class="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <h1 class="text-2xl font-extrabold tracking-tight text-ink">
            Panduan &amp; Tutorial Singkat Cahaya Maspul
          </h1>
          <p class="mt-1 text-sm text-ink-soft">
            Buku pegangan cepat untuk keluarga di toko. Kapan pun lupa cara isi stok, ubah harga, atau
            tambah barang baru, tinggal buka halaman ini lagi.
          </p>
        </div>
      </div>
    </div>

    <div class="grid gap-4 lg:grid-cols-2">
      <!-- 1. Cara Isi Stok Jika Kosong / Kulakan Datang -->
      <section class="rounded-2xl border border-line bg-white p-5 shadow-sm">
        <div class="flex items-center gap-2 text-forest-800">
          <Boxes class="h-5 w-5" aria-hidden="true" />
          <h2 class="text-base font-extrabold">1. Cara Isi Stok Barang yang Masih 0 (Habis)</h2>
        </div>
        <ol class="mt-3 list-decimal space-y-2 pl-5 text-sm text-ink-soft">
          <li>
            <strong>Cara Paling Cepat (1 klik):</strong> Buka menu
            <RouterLink to="/admin/cek-harga" class="font-bold text-forest-700 underline">
              Cek Harga &amp; Kulakan
            </RouterLink>
            → cari barang (mis. <strong>Telur</strong>) → klik tombol merah
            <span class="rounded bg-rose-50 px-1.5 py-0.5 text-xs font-bold text-rose-700">
              Stok 0 · Isi Stok
            </span>.
          </li>
          <li>
            Klik tombol kemasan cepat seperti <strong>+1 Rak (+30 btr)</strong> atau ketik langsung
            jumlah butir/bungkus yang masuk → klik <strong>Simpan Tambah Stok</strong>.
          </li>
          <li>
            <strong>Di HP Owner:</strong> Buka tab <strong>Cek Harga</strong> → ketuk badge merah
            <em>Stok Habis · Ketuk Isi Stok</em> (atau ikon kotak tambah hijau) → pilih
            <strong>+1 Rak</strong> / ketik jumlah → Simpan.
          </li>
          <li>
            <strong>Cara Lengkap (Nota Kulakan):</strong> Gunakan menu
            <RouterLink to="/admin/inventaris" class="font-bold text-forest-700 underline">
              Stok &amp; Inventaris
            </RouterLink>
            atau
            <RouterLink to="/admin/pembelian" class="font-bold text-forest-700 underline">
              Kulakan / Pembelian
            </RouterLink>
            saat pulang belanja dari Bengalon/Sangatta.
          </li>
        </ol>
      </section>

      <!-- 2. Penjelasan Stok Awal & Harga Beli / Modal -->
      <section class="rounded-2xl border border-line bg-white p-5 shadow-sm">
        <div class="flex items-center gap-2 text-forest-800">
          <Package class="h-5 w-5" aria-hidden="true" />
          <h2 class="text-base font-extrabold">2. Penjelasan Stok Awal &amp; Harga Beli (Modal)</h2>
        </div>
        <div class="mt-3 space-y-2.5 text-sm text-ink-soft">
          <p>
            Stok dan harga modal <strong>selalu disimpan dalam satuan terkecil</strong> supaya saat
            pembeli membeli eceran maupun grosir, stok otomatis terpotong dengan benar:
          </p>
          <ul class="list-disc space-y-1.5 pl-5">
            <li>
              <strong>Telur (Butir + 1/2 Rak + 1 Rak):</strong> satuan terkecil = <strong>Butir</strong>.
              Punya 10 rak = <strong>300 butir</strong>. Beli 1 rak Rp54.000 = modal
              <strong>Rp1.800 / butir</strong>.
            </li>
            <li>
              <strong>Mie Instan (Bungkus + Dus isi 40):</strong> satuan terkecil = <strong>Bungkus</strong>.
              Punya 3 dus = <strong>120 bungkus</strong>. Beli 1 dus Rp112.000 = modal
              <strong>Rp2.800 / bungkus</strong>.
            </li>
            <li>
              <strong>Kopi Sachet (Sachet + Renteng isi 10):</strong> satuan terkecil = <strong>Sachet</strong>.
              Punya 5 renteng = <strong>50 sachet</strong>.
            </li>
            <li>
              <strong>Tidak perlu hitung manual!</strong> Di form Tambah Barang kini sudah ada kotak
              <strong>Hitung Cepat dari Rak / Dus / Renteng</strong> — cukup ketik jumlah rak/dus dan
              harga belinya, sistem otomatis menghitung ke satuan terkecil.
            </li>
          </ul>
        </div>
      </section>

      <!-- 3. Cek Harga & Edit Harga 1 Klik -->
      <section class="rounded-2xl border border-line bg-white p-5 shadow-sm">
        <div class="flex items-center gap-2 text-forest-800">
          <Search class="h-5 w-5" aria-hidden="true" />
          <h2 class="text-base font-extrabold">3. Cek Harga Cepat &amp; Ubah Harga 1 Klik</h2>
        </div>
        <ul class="mt-3 list-disc space-y-2 pl-5 text-sm text-ink-soft">
          <li>
            <strong>Di Laptop Meja Kasir:</strong> Buka
            <RouterLink to="/admin/cek-harga" class="font-bold text-forest-700 underline">
              Cek Harga &amp; Kulakan
            </RouterLink>, kotak cari langsung aktif — tinggal ketik nama barang (mis.
            <em>thinwall</em>, <em>darmi</em>, <em>telur</em>) untuk melihat semua harga eceran &amp; grosir.
          </li>
          <li>
            Klik ikon pensil di sebelah harga untuk langsung mengganti harga jual tanpa pindah halaman.
          </li>
          <li>
            <strong>Di HP Keluarga:</strong> Tab pertama adalah <strong>Cek Harga</strong>. Bisa
            dipakai walau sinyal internet sedang mati (pakai data cache HP). Tombol
            <strong>Scan Cek Harga</strong> ada tepat di bawah layar (mudah ditekan 1 tangan).
          </li>
        </ul>
      </section>

      <!-- 4. Daftar Belanja Kulakan -->
      <section class="rounded-2xl border border-line bg-white p-5 shadow-sm">
        <div class="flex items-center gap-2 text-forest-800">
          <ShoppingBasket class="h-5 w-5" aria-hidden="true" />
          <h2 class="text-base font-extrabold">4. Daftar Belanja Kulakan (Bengalon / Sangatta / Sales)</h2>
        </div>
        <ul class="mt-3 list-disc space-y-2 pl-5 text-sm text-ink-soft">
          <li>
            Saat barang di rak mulai menipis, klik <strong>+ Belanja</strong> di kartu barang atau
            buka tab <strong>Belanja</strong> di HP lalu tekan <strong>Catat Belanja</strong>.
          </li>
          <li>
            Pilih tempat beli: <strong>Bengalon</strong>, <strong>Sangatta</strong>,
            <strong>Sales / Agen</strong>, atau <strong>Lainnya</strong>.
          </li>
          <li>
            Semua HP keluarga melihat daftar yang sama. Saat sedang di perjalanan dan sinyal hilang,
            daftar tetap bisa dibuka dan dicentang (nanti sinkron otomatis saat sinyal kembali).
          </li>
          <li>
            Tekan <strong>Salin WA</strong> untuk langsung menyalin daftar barang yang belum dibeli
            dan menempelkannya ke WhatsApp keluarga atau sales.
          </li>
        </ul>
      </section>

      <!-- 5. Kasir & Printer AccessGO -->
      <section class="rounded-2xl border border-line bg-white p-5 shadow-sm lg:col-span-2">
        <div class="flex items-center gap-2 text-forest-800">
          <Printer class="h-5 w-5" aria-hidden="true" />
          <h2 class="text-base font-extrabold">5. Tips Kasir HP &amp; Printer Bluetooth AccessGO</h2>
        </div>
        <div class="mt-3 grid gap-3 text-sm text-ink-soft md:grid-cols-2">
          <div class="rounded-xl bg-surface p-3.5">
            <p class="font-bold text-ink">Menyelesaikan Transaksi</p>
            <p class="mt-1">
              Ketuk kartu barang di <strong>Cek Harga</strong> → pilih satuan &amp; jumlah → buka tab
              <strong>Kasir</strong> → tekan <strong>Lanjut Bayar</strong> → ketuk chip nominal cepat
              (<strong>Uang Pas</strong> / <strong>Rp50.000</strong> / <strong>Rp100.000</strong>) →
              tekan <strong>Selesaikan Transaksi</strong> di bawah layar.
            </p>
          </div>
          <div class="rounded-xl bg-surface p-3.5">
            <p class="font-bold text-ink">Menghubungkan Printer AccessGO</p>
            <p class="mt-1">
              Pastikan izin <strong>Perangkat di sekitar (Bluetooth)</strong> sudah diizinkan di
              Pengaturan HP. Buka tab <strong>Toko / Perangkat</strong> → <strong>Kelola Printer Thermal</strong>
              → pilih printer AccessGO Bluetooth → tekan <strong>Cetak Test</strong>.
            </p>
          </div>
        </div>
      </section>
    </div>

    <!-- 6. Daftar 12 Kategori Toko -->
    <section class="rounded-2xl border border-line bg-white p-5 shadow-sm">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2 text-forest-800">
          <FolderTree class="h-5 w-5" aria-hidden="true" />
          <h2 class="text-base font-extrabold">6. Daftar 12 Kategori Resmi Toko Cahaya Maspul</h2>
        </div>
        <RouterLink
          to="/admin/produk"
          class="inline-flex items-center gap-1.5 rounded-xl bg-forest-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-forest-800"
        >
          <ClipboardList class="h-4 w-4" aria-hidden="true" />
          Buka Produk &amp; Harga
        </RouterLink>
      </div>
      <p class="mt-1 text-xs text-muted">
        Jika di daftar kategori belum muncul semua 12 kategori ini, klik tombol
        <strong>Isi 12 Kategori Standar Toko</strong> di form Tambah Produk (otomatis melengkapi kategori yang belum ada tanpa menduplikasi).
      </p>

      <div class="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        <div
          v-for="cat in categoryExamples"
          :key="cat.name"
          class="rounded-xl border border-line bg-surface p-3"
        >
          <p class="text-sm font-extrabold text-forest-800">{{ cat.name }}</p>
          <p class="mt-1 text-xs leading-relaxed text-muted">{{ cat.sample }}</p>
        </div>
      </div>
    </section>
  </div>
</template>
