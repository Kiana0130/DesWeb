import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

import { mapApiErrorMessage, publicApi } from '@/api'
import { computeMaxUnitQty, parseQtyNumber } from '@/utils/decimal'

export const DEFAULT_CATEGORY_FILTER = 'all'
export const DEFAULT_SORT = 'featured'

export const SORT_OPTIONS = Object.freeze([
  { value: 'featured', label: 'Paling populer' },
  { value: 'newest', label: 'Terbaru' },
  { value: 'name_asc', label: 'Nama A–Z' },
  { value: 'name_desc', label: 'Nama Z–A' },
  { value: 'price_asc', label: 'Harga terendah' },
  { value: 'price_desc', label: 'Harga tertinggi' },
])

export const SORT_VALUES = Object.freeze(SORT_OPTIONS.map((option) => option.value))

/**
 * Menormalisasi objek produk publik dari backend agar ramah dipakai komponen
 * katalog/kartu sembari mempertahankan seluruh data multi-satuan asli.
 */
export function normalizePublicProduct(raw) {
  if (!raw || typeof raw !== 'object') return null

  const units = Array.isArray(raw.units)
    ? raw.units.map((u) => ({
        id: u.id,
        name: u.name,
        unitSymbol: u.unitSymbol,
        deductionQty: u.deductionQty,
        sellPrice: Number(u.sellPrice) || 0,
        originalPrice:
          u.originalPrice !== null && u.originalPrice !== undefined
            ? Number(u.originalPrice)
            : null,
        allowFractionalQty: Boolean(u.allowFractionalQty),
        isDefaultWebUnit: Boolean(u.isDefaultWebUnit),
        availableBaseQty: u.availableBaseQty ?? '0.000',
        inStock: Boolean(u.inStock),
        maxOrderQty: computeMaxUnitQty(u.availableBaseQty, u.deductionQty, Boolean(u.allowFractionalQty)),
      }))
    : []

  const defaultUnit =
    units.find((u) => u.id === raw.defaultUnit?.id) ??
    units.find((u) => u.isDefaultWebUnit) ??
    units[0] ??
    null

  const anyInStock = units.some((u) => u.inStock && u.maxOrderQty > 0)

  return {
    id: raw.id,
    sku: raw.sku ?? null,
    name: raw.name ?? '',
    slug: raw.slug ?? raw.id,
    description: raw.description ?? '',
    imageUrl: raw.imageUrl ?? null,
    image: raw.imageUrl ?? null,
    isFeatured: Boolean(raw.isFeatured),
    category: raw.category ?? null,
    categoryId: raw.category?.id ?? null,
    categorySlug: raw.category?.slug ?? null,
    categoryName: raw.category?.name ?? 'Tanpa kategori',
    defaultUnit,
    units,
    // Ringkasan dari satuan default untuk tampilan kartu katalog
    price: defaultUnit?.sellPrice ?? 0,
    originalPrice: defaultUnit?.originalPrice ?? null,
    unit: defaultUnit?.name ?? '',
    unitSymbol: defaultUnit?.unitSymbol ?? '',
    inStock: defaultUnit ? defaultUnit.inStock && defaultUnit.maxOrderQty > 0 : anyInStock,
    anyInStock,
    availableBaseQty: defaultUnit ? parseQtyNumber(defaultUnit.availableBaseQty) : 0,
  }
}

export const useProductStore = defineStore('products', () => {
  const categories = ref([])
  const categoriesLoading = ref(false)
  const categoriesError = ref('')

  const featuredProducts = ref([])
  const featuredLoading = ref(false)
  const featuredError = ref('')
  const featuredIsFallback = ref(false)

  const products = ref([])
  const productsLoading = ref(false)
  const productsError = ref('')
  const productsStale = ref(false)
  const pagination = ref({
    page: 1,
    limit: 12,
    totalItems: 0,
    totalPages: 0,
  })

  const searchQuery = ref('')
  const selectedCategory = ref(DEFAULT_CATEGORY_FILTER) // menyimpan slug kategori atau 'all'
  const sortBy = ref(DEFAULT_SORT)

  const detailCache = ref(new Map())
  let catalogRequestSeq = 0

  const hasMore = computed(() => pagination.value.page < pagination.value.totalPages)

  async function fetchCategories({ force = false } = {}) {
    if (categories.value.length > 0 && !force) return categories.value
    categoriesLoading.value = true
    categoriesError.value = ''
    try {
      const res = await publicApi.getCategories()
      categories.value = Array.isArray(res.data) ? res.data : []
      return categories.value
    } catch (err) {
      categoriesError.value = mapApiErrorMessage(err, 'Gagal memuat daftar kategori.')
      return categories.value
    } finally {
      categoriesLoading.value = false
    }
  }

  async function fetchFeaturedProducts({ limit = 8 } = {}) {
    featuredLoading.value = true
    featuredError.value = ''
    featuredIsFallback.value = false
    try {
      const res = await publicApi.getProducts({ featured: true, sort: 'featured', page: 1, limit })
      let list = Array.isArray(res.data) ? res.data.map(normalizePublicProduct).filter(Boolean) : []
      if (list.length === 0) {
        const latestRes = await publicApi.getProducts({ sort: 'newest', page: 1, limit })
        list = Array.isArray(latestRes.data)
          ? latestRes.data.map(normalizePublicProduct).filter(Boolean)
          : []
        if (list.length > 0) {
          featuredIsFallback.value = true
        }
      }
      featuredProducts.value = list
      for (const item of list) {
        detailCache.value.set(item.id, item)
        detailCache.value.set(item.slug, item)
      }
      return list
    } catch (err) {
      featuredError.value = mapApiErrorMessage(err, 'Gagal memuat produk unggulan.')
      return featuredProducts.value
    } finally {
      featuredLoading.value = false
    }
  }

  async function fetchCatalog({ page = 1, limit = 12, append = false } = {}) {
    const seq = ++catalogRequestSeq
    productsLoading.value = true
    productsError.value = ''

    try {
      const res = await publicApi.getProducts({
        q: searchQuery.value.trim() || undefined,
        category: selectedCategory.value !== DEFAULT_CATEGORY_FILTER ? selectedCategory.value : undefined,
        sort: sortBy.value,
        page,
        limit,
      })

      if (seq !== catalogRequestSeq) return products.value

      const normalized = Array.isArray(res.data)
        ? res.data.map(normalizePublicProduct).filter(Boolean)
        : []

      if (append && page > 1) {
        const seen = new Set(products.value.map((p) => p.id))
        products.value = [...products.value, ...normalized.filter((p) => !seen.has(p.id))]
      } else {
        products.value = normalized
      }

      for (const item of normalized) {
        detailCache.value.set(item.id, item)
        detailCache.value.set(item.slug, item)
      }

      pagination.value = res.pagination ?? {
        page,
        limit,
        totalItems: products.value.length,
        totalPages: normalized.length > 0 ? 1 : 0,
      }
      productsStale.value = false
      return products.value
    } catch (err) {
      if (seq !== catalogRequestSeq) return products.value
      productsError.value = mapApiErrorMessage(err, 'Gagal memuat katalog produk.')
      if (products.value.length > 0) productsStale.value = true
      return products.value
    } finally {
      if (seq === catalogRequestSeq) {
        productsLoading.value = false
      }
    }
  }

  async function fetchProductDetail(idOrSlug, { force = true } = {}) {
    const key = String(idOrSlug ?? '').trim()
    if (!key) return null
    if (!force && detailCache.value.has(key)) {
      return detailCache.value.get(key)
    }
    const res = await publicApi.getProductDetail(key)
    const normalized = normalizePublicProduct(res.data)
    if (normalized) {
      detailCache.value.set(normalized.id, normalized)
      detailCache.value.set(normalized.slug, normalized)
    }
    return normalized
  }

  async function fetchRelatedProducts(categorySlug, excludeProductId, limit = 4) {
    try {
      const res = await publicApi.getProducts({
        category: categorySlug || undefined,
        sort: 'featured',
        page: 1,
        limit: limit + 1,
      })
      const list = Array.isArray(res.data) ? res.data.map(normalizePublicProduct).filter(Boolean) : []
      return list.filter((item) => item.id !== excludeProductId).slice(0, limit)
    } catch {
      return []
    }
  }

  function setSearchQuery(query) {
    searchQuery.value = typeof query === 'string' ? query : ''
  }

  function setCategoryFilter(categorySlug) {
    selectedCategory.value =
      categorySlug && categorySlug !== '' ? String(categorySlug) : DEFAULT_CATEGORY_FILTER
  }

  function setSortBy(sortOption) {
    if (SORT_VALUES.includes(sortOption)) {
      sortBy.value = sortOption
    }
  }

  function resetFilters() {
    searchQuery.value = ''
    selectedCategory.value = DEFAULT_CATEGORY_FILTER
    sortBy.value = DEFAULT_SORT
  }

  return {
    categories,
    categoriesLoading,
    categoriesError,
    featuredProducts,
    featuredLoading,
    featuredError,
    featuredIsFallback,
    products,
    productsLoading,
    productsError,
    productsStale,
    pagination,
    hasMore,
    searchQuery,
    selectedCategory,
    sortBy,
    fetchCategories,
    fetchFeaturedProducts,
    fetchCatalog,
    fetchProductDetail,
    fetchRelatedProducts,
    setSearchQuery,
    setCategoryFilter,
    setSortBy,
    resetFilters,
  }
})
