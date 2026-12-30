<script setup>
import { RouterLink } from 'vue-router'
import {
  BarChart3,
  BookOpen,
  Boxes,
  ClipboardList,
  ExternalLink,
  Package,
  Receipt,
  Settings,
  ShoppingBag,
  Smartphone,
  Tag,
} from '@lucide/vue'
</script>

<template>
  <section
    class="rounded-card border border-line bg-white p-5 shadow-card sm:p-6"
    aria-labelledby="quick-actions-heading"
  >
    <h2 id="quick-actions-heading" class="text-base font-extrabold tracking-tight text-ink">
      Aksi Cepat
    </h2>

    <div class="mt-4 flex flex-col gap-2">
      <RouterLink
        to="/admin/cek-harga"
        class="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-bold text-forest-900 shadow-sm transition-colors hover:bg-brand-400"
      >
        <Tag class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Cek Harga &amp; Belanja Kulakan
      </RouterLink>

      <RouterLink
        to="/admin/produk"
        class="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-mint-100 px-4 text-sm font-bold text-forest-700 transition-colors hover:bg-mint-200"
      >
        <Package class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Kelola Produk &amp; Harga
      </RouterLink>

      <RouterLink
        to="/admin/inventaris"
        class="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-soft transition-colors hover:border-brand-200 hover:bg-mint-50"
      >
        <Boxes class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Inventaris &amp; Stok
      </RouterLink>

      <RouterLink
        to="/admin/pembelian"
        class="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-soft transition-colors hover:border-brand-200 hover:bg-mint-50"
      >
        <ShoppingBag class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Pembelian Stok (Kulakan)
      </RouterLink>

      <RouterLink
        to="/admin/pesanan"
        class="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-soft transition-colors hover:border-brand-200 hover:bg-mint-50"
      >
        <ClipboardList class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Pesanan Website
      </RouterLink>

      <RouterLink
        to="/admin/transaksi-pos"
        class="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-soft transition-colors hover:border-brand-200 hover:bg-mint-50"
      >
        <Receipt class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Riwayat POS &amp; Retur
      </RouterLink>

      <RouterLink
        to="/admin/laporan"
        class="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-soft transition-colors hover:border-brand-200 hover:bg-mint-50"
      >
        <BarChart3 class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Laporan Penjualan &amp; Laba
      </RouterLink>

      <RouterLink
        to="/admin/perangkat"
        class="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-soft transition-colors hover:border-brand-200 hover:bg-mint-50"
      >
        <Smartphone class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Perangkat POS
      </RouterLink>

      <RouterLink
        to="/admin/pengaturan"
        class="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-soft transition-colors hover:border-brand-200 hover:bg-mint-50"
      >
        <Settings class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Pengaturan Toko &amp; PIN
      </RouterLink>

      <RouterLink
        to="/admin/panduan"
        class="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-soft transition-colors hover:border-brand-200 hover:bg-mint-50"
      >
        <BookOpen class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Panduan &amp; Tutorial
      </RouterLink>

      <RouterLink
        to="/"
        class="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-muted transition-colors hover:text-forest-700"
      >
        <ExternalLink class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Lihat Website Pelanggan
      </RouterLink>
    </div>
  </section>
</template>
