<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Plus, RefreshCw } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import Breadcrumb from '@/components/customer/Breadcrumb.vue'
import CatalogFilters from '@/components/customer/CatalogFilters.vue'
import ProductGrid from '@/components/customer/ProductGrid.vue'
import {
  DEFAULT_CATEGORY_FILTER,
  DEFAULT_SORT,
  SORT_VALUES,
  useProductStore,
} from '@/stores/products'

const PAGE_LIMIT = 12

const route = useRoute()
const router = useRouter()
const productStore = useProductStore()

const loadingMore = ref(false)
let debounceTimer = null

const totalProducts = computed(() => productStore.pagination.totalItems)
const hasActiveFilters = computed(
  () =>
    productStore.searchQuery.trim() !== '' ||
    productStore.selectedCategory !== DEFAULT_CATEGORY_FILTER ||
    productStore.sortBy !== DEFAULT_SORT,
)

const breadcrumbItems = [{ label: 'Beranda', to: '/' }, { label: 'Katalog' }]

function parseQuery(query) {
  const category = typeof query.kategori === 'string' && query.kategori.trim()
    ? query.kategori.trim()
    : DEFAULT_CATEGORY_FILTER
  const search = typeof query.q === 'string' ? query.q.trim() : ''
  const sort = SORT_VALUES.includes(query.sort) ? query.sort : DEFAULT_SORT
  return { category, search, sort }
}

function buildQuery() {
  const query = {}
  const search = productStore.searchQuery.trim()
  if (search) query.q = search
  if (productStore.selectedCategory !== DEFAULT_CATEGORY_FILTER) {
    query.kategori = productStore.selectedCategory
  }
  if (productStore.sortBy !== DEFAULT_SORT) query.sort = productStore.sortBy
  return query
}

function sameQuery(a, b) {
  const keysA = Object.keys(a).filter((k) => a[k] !== undefined && a[k] !== '')
  const keysB = Object.keys(b).filter((k) => b[k] !== undefined && b[k] !== '')
  if (keysA.length !== keysB.length) return false
  return keysA.every((k) => String(a[k]) === String(b[k]))
}

function scheduleFetch({ immediate = false } = {}) {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
  if (immediate) {
    productStore.fetchCatalog({ page: 1, limit: PAGE_LIMIT, append: false })
    return
  }
  debounceTimer = setTimeout(() => {
    productStore.fetchCatalog({ page: 1, limit: PAGE_LIMIT, append: false })
  }, 250)
}

onMounted(async () => {
  await productStore.fetchCategories()
  const parsed = parseQuery(route.query)
  productStore.setSearchQuery(parsed.search)
  productStore.setCategoryFilter(parsed.category)
  productStore.setSortBy(parsed.sort)
  scheduleFetch({ immediate: true })
})

onBeforeUnmount(() => {
  if (debounceTimer) clearTimeout(debounceTimer)
})

watch(
  () => route.query,
  (query) => {
    if (route.name !== 'catalog') return
    const parsed = parseQuery(query)
    const changed =
      productStore.searchQuery !== parsed.search ||
      productStore.selectedCategory !== parsed.category ||
      productStore.sortBy !== parsed.sort
    if (changed) {
      productStore.setSearchQuery(parsed.search)
      productStore.setCategoryFilter(parsed.category)
      productStore.setSortBy(parsed.sort)
      scheduleFetch({ immediate: true })
    }
  },
)

function syncUrl() {
  const nextQuery = buildQuery()
  if (sameQuery(route.query, nextQuery)) return
  router.replace({ path: '/katalog', query: nextQuery })
}

function setSearchQuery(value) {
  productStore.setSearchQuery(value)
  syncUrl()
  scheduleFetch({ immediate: false })
}

function setCategoryFilter(categorySlug) {
  productStore.setCategoryFilter(categorySlug)
  syncUrl()
  scheduleFetch({ immediate: true })
}

function setSortBy(value) {
  productStore.setSortBy(value)
  syncUrl()
  scheduleFetch({ immediate: true })
}

function resetFilters() {
  productStore.resetFilters()
  syncUrl()
  scheduleFetch({ immediate: true })
}

async function loadMore() {
  if (loadingMore.value || !productStore.hasMore) return
  loadingMore.value = true
  await productStore.fetchCatalog({
    page: productStore.pagination.page + 1,
    limit: PAGE_LIMIT,
    append: true,
  })
  loadingMore.value = false
}
</script>

<template>
  <div class="pb-6">
    <section class="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <Breadcrumb :items="breadcrumbItems" />

      <div class="mt-4">
        <CatalogFilters
          :categories="productStore.categories"
          :search-query="productStore.searchQuery"
          :selected-category="productStore.selectedCategory"
          :sort-by="productStore.sortBy"
          :result-count="totalProducts"
          :loading="productStore.productsLoading"
          @update:search-query="setSearchQuery"
          @update:selected-category="setCategoryFilter"
          @update:sort-by="setSortBy"
          @reset="resetFilters"
        />
      </div>
    </section>

    <section class="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 lg:px-8" aria-label="Daftar produk">
      <InfoBanner
        v-if="productStore.productsError"
        class="mb-5"
        variant="error"
        :title="productStore.productsStale ? 'Data katalog mungkin belum terbaru' : 'Gagal memuat katalog'"
        :description="productStore.productsError"
      >
        <BaseButton
          class="mt-2"
          variant="outline"
          size="sm"
          @click="scheduleFetch({ immediate: true })"
        >
          <template #icon-left>
            <RefreshCw class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          </template>
          Coba lagi
        </BaseButton>
      </InfoBanner>

      <div
        v-if="productStore.productsLoading && productStore.products.length === 0"
        class="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
        aria-label="Memuat daftar produk"
      >
        <div
          v-for="n in 8"
          :key="n"
          class="h-72 animate-pulse rounded-card border border-line bg-white p-3"
        />
      </div>

      <ProductGrid
        v-else
        :products="productStore.products"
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
          {{ productStore.products.length }} dari {{ totalProducts }} produk ditampilkan
        </p>

        <BaseButton
          v-if="productStore.hasMore"
          variant="outline"
          :loading="loadingMore"
          data-testid="load-more"
          @click="loadMore"
        >
          <template #icon-left>
            <Plus class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          </template>
          Muat Lebih Banyak
        </BaseButton>
      </div>

      <InfoBanner
        class="mt-8"
        variant="info"
        description="Harga dan ketersediaan stok bersumber langsung dari sistem toko. Beberapa produk menyediakan pilihan satuan (eceran, pack, karton, atau timbang) di halaman detail produk."
      />
    </section>
  </div>
</template>
