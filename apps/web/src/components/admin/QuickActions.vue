<script setup>
import { RouterLink } from 'vue-router'
import { ClipboardList, ExternalLink, Package } from '@lucide/vue'
</script>

<template>
  <section
    class="rounded-card border border-line bg-white p-5 shadow-card sm:p-6"
    aria-labelledby="quick-actions-heading"
  >
    <h2 id="quick-actions-heading" class="text-base font-extrabold tracking-tight text-ink">
      Aksi Cepat
    </h2>

    <div class="mt-4 flex flex-col gap-2.5">
      <RouterLink
        to="/admin/produk"
        class="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-bold text-forest-900 shadow-sm transition-colors hover:bg-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
      >
        <Package class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Kelola Produk
      </RouterLink>

      <RouterLink
        to="/admin/pesanan"
        class="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-mint-100 px-4 text-sm font-bold text-forest-700 transition-colors hover:bg-mint-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
      >
        <ClipboardList class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Kelola Pesanan
      </RouterLink>

      <RouterLink
        to="/"
        class="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-soft transition-colors hover:border-brand-200 hover:bg-mint-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
      >
        <ExternalLink class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Lihat Toko
      </RouterLink>
    </div>

    <p class="mt-4 text-xs leading-relaxed text-muted">
      Data simulasi untuk demonstrasi frontend. Perubahan tersimpan di penyimpanan lokal browser.
    </p>
  </section>
</template>
