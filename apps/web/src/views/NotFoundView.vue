<script setup>
import { RouterLink } from 'vue-router'
import { ArrowLeft, Compass } from '@lucide/vue'
</script>

<template>
  <section
    class="mx-auto flex w-full max-w-6xl flex-col items-center px-4 py-16 text-center sm:px-6 sm:py-20 lg:px-8 lg:py-24"
  >
    <span
      class="flex h-16 w-16 items-center justify-center rounded-2xl bg-mint-100 text-forest-700 ring-1 ring-mint-200"
      aria-hidden="true"
    >
      <Compass class="h-8 w-8" :stroke-width="1.6" />
    </span>

    <p class="mt-6 text-[11px] font-bold tracking-[0.16em] text-forest-700 uppercase sm:text-xs">
      Galat 404
    </p>

    <h1 class="mt-2 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
      Halaman tidak ditemukan
    </h1>

    <p class="mt-3 max-w-md text-sm leading-relaxed text-muted sm:text-base">
      Maaf, halaman yang Anda cari tidak tersedia atau sudah dipindahkan. Silakan kembali ke beranda
      untuk melanjutkan belanja di Cahaya Maspul.
    </p>

    <RouterLink
      to="/"
      class="mt-7 inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-500 px-6 text-sm font-bold text-forest-900 shadow-sm transition-colors hover:bg-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
    >
      <ArrowLeft class="h-5 w-5" :stroke-width="2" aria-hidden="true" />
      Kembali ke Beranda
    </RouterLink>
  </section>
</template>
