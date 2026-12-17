<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Plus } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import Breadcrumb from '@/components/customer/Breadcrumb.vue'
import CatalogFilters from '@/components/customer/CatalogFilters.vue'
import ProductGrid from '@/components/customer/ProductGrid.vue'
import { CATEGORIES } from '@/data/categories'
import {
  DEFAULT_CATEGORY_FILTER,
  DEFAULT_SORT,
  SORT_OPTIONS,
  useProductStore,
} from '@/stores/products'

const PAGE_SIZE = 4

const route = useRoute()
const router = useRouter()
const productStore = useProductStore()

const visibleCount = ref(PAGE_SIZE)

const SLUG_TO_ID = new Map(CATEGORIES.map((category) => [category.slug, category.id]))
const ID_TO_SLUG = new Map(CATEGORIES.map((category) => [category.id, category.slug]))
const SORT_VALUES = SORT_OPTIONS.map((option) => option.value)

const totalProducts = computed(() => productStore.filteredProducts.length)
const visibleProducts = computed(() => productStore.filteredProducts.slice(0, visibleCount.value))
const hasMore = computed(() => totalProducts.value > visibleCount.value)
const hasActiveFilters = computed(
  () =>
    productStore.searchQuery.trim() !== '' ||
    productStore.selectedCategory !== DEFAULT_CATEGORY_FILTER ||
    productStore.sortBy !== DEFAULT_SORT,
)

const breadcrumbItems = [{ label: 'Beranda', to: '/' }, { label: 'Katalog' }]

/**
 * Baca filter dari query URL. Slug kategori tak dikenal diabaikan dengan aman
 * (dianggap "Semua") dan dibersihkan dari URL.
 */
function parseQuery(query) {
  const slug = typeof query.kategori === 'string' ? query.kategori : ''
  const categoryId = SLUG_TO_ID.get(slug) ?? DEFAULT_CATEGORY_FILTER
  const search = typeof query.q === 'string' ? query.q.trim() : ''
  const sort = SORT_VALUES.includes(query.sort) ? query.sort : DEFAULT_SORT

  const clean = {}
  if (categoryId !== DEFAULT_CATEGORY_FILTER) clean.kategori = ID_TO_SLUG.get(categoryId)
  if (search) clean.q = search
  if (sort !== DEFAULT_SORT) clean.sort = sort

  const hadInvalid =
    (Boolean(slug) && !SLUG_TO_ID.has(slug)) ||
    (query.sort !== undefined && !SORT_VALUES.includes(query.sort))

  return { categoryId, search, sort, clean, hadInvalid }
}

function buildQuery() {
  const query = {}
  const search = productStore.searchQuery.trim()
  if (search) query.q = search
  if (productStore.selectedCategory !== DEFAULT_CATEGORY_FILTER) {
    const slug = ID_TO_SLUG.get(productStore.selectedCategory)
    if (slug) query.kategori = slug
  }
  if (productStore.sortBy !== DEFAULT_SORT) query.sort = productStore.sortBy
  return query
}

function sameQuery(a, b) {
  const keysA = Object.keys(a).filter((key) => a[key] !== undefined && a[key] !== '')
  const keysB = Object.keys(b).filter((key) => b[key] !== undefined && b[key] !== '')
  if (keysA.length !== keysB.length) return false
  return keysA.every((key) => String(a[key]) === String(b[key]))
}

// URL -> store (termasuk saat halaman dibuka langsung atau tombol back/forward).
watch(
  () => route.query,
  (query) => {
    if (route.name !== 'catalog') return

    const parsed = parseQuery(query)
    const changed =
      productStore.searchQuery !== parsed.search ||
      productStore.selectedCategory !== parsed.categoryId ||
      productStore.sortBy !== parsed.sort

    if (changed) {
      productStore.setSearchQuery(parsed.search)
      productStore.setCategoryFilter(parsed.categoryId)
      productStore.setSortBy(parsed.sort)
    }

    visibleCount.value = PAGE_SIZE

    if (parsed.hadInvalid) {
      router.replace({ path: '/katalog', query: parsed.clean })
    }
  },
  { immediate: true },
)

// store -> URL (pakai replace agar tidak menumpuk history saat mengetik).
watch(
  () => [productStore.searchQuery, productStore.selectedCategory, productStore.sortBy],
  () => {
    visibleCount.value = PAGE_SIZE
    const nextQuery = buildQuery()
    if (sameQuery(route.query, nextQuery)) return
    router.replace({ path: '/katalog', query: nextQuery })
  },
)

function setSearchQuery(value) {
  productStore.setSearchQuery(value)
}

function setCategoryFilter(categoryId) {
  productStore.setCategoryFilter(categoryId)
}

function setSortBy(value) {
  productStore.setSortBy(value)
}

function resetFilters() {
  productStore.resetFilters()
}

function loadMore() {
  visibleCount.value += PAGE_SIZE
}
</script>

<template>
  <div class="pb-6">
    <section class="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <Breadcrumb :items="breadcrumbItems" />

      <div class="mt-4">
        <CatalogFilters
          :search-query="productStore.searchQuery"
          :selected-category="productStore.selectedCategory"
          :sort-by="productStore.sortBy"
          :result-count="totalProducts"
          @update:search-query="setSearchQuery"
          @update:selected-category="setCategoryFilter"
          @update:sort-by="setSortBy"
          @reset="resetFilters"
        />
      </div>
    </section>

    <section class="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 lg:px-8" aria-label="Daftar produk">
      <ProductGrid
        :products="visibleProducts"
        :empty-title="hasActiveFilters ? 'Produk tidak ditemukan' : 'Belum ada produk'"
        :empty-description="
          hasActiveFilters
            ? 'Coba kata kunci lain atau ubah filter kategori untuk melihat produk lainnya.'
            : 'Katalog masih kosong. Silakan kembali lagi nanti.'
        "
      >
        <template v-if="hasActiveFilters" #empty-action>
          <BaseButton variant="outline" @click="resetFilters">Reset filter</BaseButton>
        </template>
      </ProductGrid>

      <div v-if="totalProducts > 0" class="mt-7 flex flex-col items-center gap-3">
        <p class="text-xs text-muted sm:text-sm">
          {{ visibleProducts.length }} dari {{ totalProducts }} produk ditampilkan
        </p>

        <BaseButton v-if="hasMore" variant="outline" data-testid="load-more" @click="loadMore">
          <template #icon-left>
            <Plus class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          </template>
          Muat Lebih Banyak
        </BaseButton>
      </div>

      <InfoBanner
        class="mt-8"
        variant="info"
        description="Harga eceran per kemasan. Untuk ketersediaan stok terkini, periksa informasi stok di halaman produk masing-masing."
      />
    </section>
  </div>
</template>
