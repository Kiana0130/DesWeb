<script setup>
import { onMounted } from 'vue'
import { ArrowRight, RefreshCw } from '@lucide/vue'
import { RouterLink } from 'vue-router'

import BaseButton from '@/components/common/BaseButton.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import CategoryCard from '@/components/customer/CategoryCard.vue'
import HeroSection from '@/components/customer/HeroSection.vue'
import ProductGrid from '@/components/customer/ProductGrid.vue'
import WholesaleBanner from '@/components/customer/WholesaleBanner.vue'
import { useProductStore } from '@/stores/products'
import { useStoreProfileStore } from '@/stores/storeProfile'

const productStore = useProductStore()
const storeProfileStore = useStoreProfileStore()

async function loadHome() {
  await Promise.all([
    storeProfileStore.fetchProfile(),
    productStore.fetchCategories(),
    productStore.fetchFeaturedProducts({ limit: 8 }),
  ])
}

onMounted(() => {
  loadHome()
})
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

      <InfoBanner
        v-if="productStore.categoriesError"
        class="mt-5"
        variant="error"
        title="Gagal memuat kategori"
        :description="productStore.categoriesError"
      >
        <BaseButton
          class="mt-2"
          variant="outline"
          size="sm"
          @click="productStore.fetchCategories({ force: true })"
        >
          <template #icon-left>
            <RefreshCw class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          </template>
          Coba lagi
        </BaseButton>
      </InfoBanner>

      <div
        v-else-if="productStore.categoriesLoading && productStore.categories.length === 0"
        class="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        aria-label="Memuat kategori"
      >
        <div
          v-for="n in 6"
          :key="n"
          class="h-24 animate-pulse rounded-card border border-line bg-white p-4"
        />
      </div>

      <div
        v-else-if="productStore.categories.length > 0"
        class="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      >
        <CategoryCard
          v-for="category in productStore.categories"
          :key="category.id"
          :category="category"
        />
      </div>

      <p v-else class="mt-5 text-sm text-muted">Belum ada kategori aktif yang ditampilkan.</p>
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
            {{ productStore.featuredIsFallback ? 'Produk Tersedia di Toko' : 'Produk Unggulan' }}
          </h2>
          <p class="mt-1.5 text-sm leading-relaxed text-muted sm:text-[15px]">
            {{
              productStore.featuredIsFallback
                ? 'Daftar produk terbaru yang siap dipesan dan diambil langsung di toko.'
                : 'Pilihan favorit untuk kebutuhan sehari-hari.'
            }}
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
        <InfoBanner
          v-if="productStore.featuredError"
          variant="error"
          title="Gagal memuat produk unggulan"
          :description="productStore.featuredError"
        >
          <BaseButton
            class="mt-2"
            variant="outline"
            size="sm"
            @click="productStore.fetchFeaturedProducts({ limit: 8 })"
          >
            <template #icon-left>
              <RefreshCw class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            </template>
            Coba lagi
          </BaseButton>
        </InfoBanner>

        <div
          v-else-if="productStore.featuredLoading && productStore.featuredProducts.length === 0"
          class="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
          aria-label="Memuat produk unggulan"
        >
          <div
            v-for="n in 4"
            :key="n"
            class="h-72 animate-pulse rounded-card border border-line bg-white p-3"
          />
        </div>

        <ProductGrid
          v-else
          :products="productStore.featuredProducts"
          empty-title="Belum ada produk unggulan"
          empty-description="Produk unggulan akan tampil di sini setelah diaktifkan oleh pemilik toko."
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
          {{ storeProfileStore.profile.type }}
        </span>
        <h2 id="cta-heading" class="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
          Mulai belanja di {{ storeProfileStore.storeName }}
        </h2>
        <p class="max-w-xl text-sm leading-relaxed text-muted sm:text-[15px]">
          {{ storeProfileStore.profile.tagline }}. Lihat seluruh produk yang tersedia, lalu pilih
          satuan dan jumlah sesuai kebutuhan Anda.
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
