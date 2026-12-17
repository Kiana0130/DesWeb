<script setup>
import { ArrowRight } from '@lucide/vue'
import { RouterLink } from 'vue-router'

import CategoryCard from '@/components/customer/CategoryCard.vue'
import HeroSection from '@/components/customer/HeroSection.vue'
import ProductGrid from '@/components/customer/ProductGrid.vue'
import WholesaleBanner from '@/components/customer/WholesaleBanner.vue'
import { CATEGORIES } from '@/data/categories'
import { STORE_PROFILE } from '@/data/store'
import { useProductStore } from '@/stores/products'

const productStore = useProductStore()
</script>

<template>
  <div class="pb-4">
    <HeroSection
      image-src="/images/hero/hero-sembako.webp"
      image-alt="Bahan kebutuhan dapur: bawang, jahe, kentang, dan rempah"
    />

    <section
      class="mx-auto w-full max-w-6xl px-4 pt-12 sm:px-6 sm:pt-14 lg:px-8"
      aria-labelledby="kategori-heading"
    >
      <div class="max-w-2xl">
        <h2
          id="kategori-heading"
          class="text-xl font-extrabold tracking-tight text-ink sm:text-2xl"
        >
          Kategori Pilihan
        </h2>
        <p class="mt-1.5 text-sm leading-relaxed text-muted sm:text-[15px]">
          Temukan kebutuhan dapur sesuai kategori yang Anda cari.
        </p>
      </div>

      <div class="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <CategoryCard v-for="category in CATEGORIES" :key="category.id" :category="category" />
      </div>
    </section>

    <section
      class="mx-auto w-full max-w-6xl px-4 pt-12 sm:px-6 sm:pt-14 lg:px-8"
      aria-labelledby="unggulan-heading"
    >
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div class="max-w-2xl">
          <h2
            id="unggulan-heading"
            class="text-xl font-extrabold tracking-tight text-ink sm:text-2xl"
          >
            Produk Unggulan
          </h2>
          <p class="mt-1.5 text-sm leading-relaxed text-muted sm:text-[15px]">
            Pilihan favorit untuk kebutuhan sehari-hari.
          </p>
        </div>

        <RouterLink
          to="/katalog"
          class="inline-flex items-center gap-1.5 rounded-lg py-2 text-sm font-bold text-forest-700 transition-colors hover:text-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          Lihat semua
          <ArrowRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
        </RouterLink>
      </div>

      <div class="mt-5">
        <ProductGrid
          :products="productStore.featuredProducts"
          empty-title="Belum ada produk unggulan"
          empty-description="Produk unggulan akan tampil di sini setelah ditambahkan admin."
        />
      </div>
    </section>

    <section class="mx-auto w-full max-w-6xl px-4 pt-12 sm:px-6 sm:pt-14 lg:px-8">
      <WholesaleBanner />
    </section>

    <section
      class="mx-auto w-full max-w-6xl px-4 pt-10 sm:px-6 sm:pt-12 lg:px-8"
      aria-labelledby="cta-heading"
    >
      <div
        class="flex flex-col items-center gap-4 rounded-panel bg-white px-6 py-8 text-center ring-1 ring-line sm:py-10"
      >
        <span class="text-[11px] font-bold tracking-[0.16em] text-forest-700 uppercase sm:text-xs">
          {{ STORE_PROFILE.type }}
        </span>
        <h2 id="cta-heading" class="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
          Mulai belanja di Cahaya Maspul
        </h2>
        <p class="max-w-xl text-sm leading-relaxed text-muted sm:text-[15px]">
          {{ STORE_PROFILE.tagline }}. Lihat seluruh produk yang tersedia, lalu pilih sesuai
          kebutuhan Anda.
        </p>
        <RouterLink
          to="/katalog"
          class="mt-1 inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-500 px-6 text-sm font-bold text-forest-900 shadow-sm transition-colors hover:bg-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          Buka Katalog Produk
          <ArrowRight class="h-5 w-5" :stroke-width="2" aria-hidden="true" />
        </RouterLink>
      </div>
    </section>
  </div>
</template>
