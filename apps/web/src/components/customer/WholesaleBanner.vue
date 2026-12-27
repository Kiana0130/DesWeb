<script setup>
import { RouterLink } from 'vue-router'
import { ArrowRight, Store } from '@lucide/vue'
</script>

<template>
  <section
    class="flex flex-col gap-5 rounded-panel bg-cream-100 p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between lg:gap-8"
  >
    <div class="max-w-2xl">
      <p
        class="flex items-center gap-2 text-[11px] font-bold tracking-[0.16em] text-amber-800 uppercase sm:text-xs"
      >
        <Store class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Untuk kebutuhan usaha
      </p>

      <h2 class="mt-2 text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
        Belanja banyak untuk usaha?
      </h2>

      <p class="mt-2 text-sm leading-relaxed text-ink-soft sm:text-[15px]">
        Stok warung, kebutuhan katering, atau belanja bulanan — lihat katalog lengkap kami dan pilih
        kebutuhan yang Anda cari.
      </p>
    </div>

    <RouterLink
      to="/katalog"
      class="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl border border-line bg-white px-5 text-sm font-bold text-ink transition-colors hover:border-brand-200 hover:bg-mint-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
    >
      Lihat Katalog
      <ArrowRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
    </RouterLink>
  </section>
</template>
