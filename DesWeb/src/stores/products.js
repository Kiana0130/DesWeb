import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'

import { CATEGORY_IDS, getCategoryName } from '@/data/categories'
import { PRODUCTS } from '@/data/products'
import { STORAGE_KEYS, readStorage, writeStorage } from '@/utils/storage'
import {
  cloneProduct,
  isPlainObject,
  normalizeStoredProduct,
  sanitizeSlug,
  validateProductPayload,
} from '@/utils/schemas'

export const DEFAULT_CATEGORY_FILTER = 'all'
export const DEFAULT_SORT = 'populer'

export const SORT_OPTIONS = Object.freeze([
  { value: 'populer', label: 'Paling populer' },
  { value: 'nama-asc', label: 'Nama A–Z' },
  { value: 'nama-desc', label: 'Nama Z–A' },
  { value: 'harga-terendah', label: 'Harga terendah' },
  { value: 'harga-tertinggi', label: 'Harga tertinggi' },
])

const SORT_VALUES = SORT_OPTIONS.map((option) => option.value)
const PRODUCT_ID_PATTERN = /^prd-(\d+)$/

// Peta gambar aset lokal dari seed. Hanya dipakai untuk mengisi produk yang
// belum punya gambar (mis. data lama di LocalStorage dengan `image: null`);
// gambar yang sudah diatur admin tidak pernah ditimpa.
const SEED_IMAGES = new Map(PRODUCTS.filter((product) => product.image).map((p) => [p.id, p.image]))

function enrichWithSeedImages(products) {
  return products.map((product) => {
    if (product.image) return product
    const seedImage = SEED_IMAGES.get(product.id)
    return seedImage ? { ...product, image: seedImage } : product
  })
}

function loadProducts() {
  const stored = readStorage(STORAGE_KEYS.products, null)
  if (Array.isArray(stored)) {
    const seenIds = new Set()
    const seenSlugs = new Set()
    const cleaned = []
    for (const entry of stored) {
      const product = normalizeStoredProduct(entry)
      if (!product || seenIds.has(product.id) || seenSlugs.has(product.slug)) continue
      seenIds.add(product.id)
      seenSlugs.add(product.slug)
      cleaned.push(product)
    }
    // Array kosong tetap dihormati sebagai data valid; array yang seluruh isinya
    // rusak dianggap tidak valid sehingga jatuh kembali ke seed.
    if (stored.length === 0 || cleaned.length > 0) return enrichWithSeedImages(cleaned)
  }
  return PRODUCTS.map(cloneProduct)
}

function nextProductId(products) {
  const usedIds = new Set(products.map((product) => product.id))
  let highest = 0
  for (const product of products) {
    const match = PRODUCT_ID_PATTERN.exec(product.id)
    if (match) highest = Math.max(highest, Number(match[1]))
  }
  let sequence = highest + 1
  let candidate = `prd-${String(sequence).padStart(3, '0')}`
  while (usedIds.has(candidate)) {
    sequence += 1
    candidate = `prd-${String(sequence).padStart(3, '0')}`
  }
  return candidate
}

function makeUniqueSlug(base, usedSlugs) {
  let slug = base
  let suffix = 2
  while (!slug || usedSlugs.has(slug)) {
    slug = `${base || 'produk'}-${suffix}`
    suffix += 1
  }
  return slug
}

export const useProductStore = defineStore('products', () => {
  const products = ref(loadProducts())
  const searchQuery = ref('')
  const selectedCategory = ref(DEFAULT_CATEGORY_FILTER)
  const sortBy = ref(DEFAULT_SORT)

  const activeProducts = computed(() => products.value.filter((product) => product.isActive))

  const featuredProducts = computed(() =>
    activeProducts.value.filter((product) => product.isFeatured),
  )

  const filteredProducts = computed(() => {
    const query = searchQuery.value.trim().toLowerCase()
    const category = selectedCategory.value

    let result = activeProducts.value.filter((product) => {
      if (category !== DEFAULT_CATEGORY_FILTER && product.categoryId !== category) return false
      if (!query) return true
      const haystack = [
        product.name,
        product.description,
        product.unit,
        product.slug,
        getCategoryName(product.categoryId),
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(query)
    })

    if (sortBy.value === 'nama-asc') {
      result = [...result].sort((a, b) => a.name.localeCompare(b.name, 'id'))
    } else if (sortBy.value === 'nama-desc') {
      result = [...result].sort((a, b) => b.name.localeCompare(a.name, 'id'))
    } else if (sortBy.value === 'harga-terendah') {
      result = [...result].sort((a, b) => a.price - b.price || a.name.localeCompare(b.name, 'id'))
    } else if (sortBy.value === 'harga-tertinggi') {
      result = [...result].sort((a, b) => b.price - a.price || a.name.localeCompare(b.name, 'id'))
    }
    // 'populer' mempertahankan urutan katalog yang sudah dikurasi (produk unggulan
    // di depan) sehingga halaman menghormati urutan data seed.
    return result
  })

  watch(
    products,
    (value) => {
      writeStorage(STORAGE_KEYS.products, value)
    },
    { deep: true, flush: 'sync' },
  )

  function getProductById(id) {
    return products.value.find((product) => product.id === id) ?? null
  }

  function getProductBySlug(slug) {
    const normalized = sanitizeSlug(slug)
    if (!normalized) return null
    return products.value.find((product) => product.slug === normalized) ?? null
  }

  function addProduct(productData) {
    const result = validateProductPayload(productData, { mode: 'create' })
    if (!result.ok) return { success: false, reason: result.reason }

    const usedIds = new Set(products.value.map((product) => product.id))
    const providedId = typeof productData?.id === 'string' ? productData.id.trim() : ''
    if (providedId) {
      if (usedIds.has(providedId)) return { success: false, reason: 'DUPLICATE_ID' }
    }
    const id = providedId || nextProductId(products.value)

    const usedSlugs = new Set(products.value.map((product) => product.slug))
    let slug
    if (result.value.slug) {
      if (usedSlugs.has(result.value.slug)) return { success: false, reason: 'DUPLICATE_SLUG' }
      slug = result.value.slug
    } else {
      slug = makeUniqueSlug(sanitizeSlug(result.value.name), usedSlugs)
    }

    const product = { id, ...result.value, slug }
    products.value.push(product)
    return { success: true, product }
  }

  function updateProduct(id, updatedData) {
    const index = products.value.findIndex((product) => product.id === id)
    if (index === -1) return { success: false, reason: 'PRODUCT_NOT_FOUND' }
    if (!isPlainObject(updatedData)) return { success: false, reason: 'INVALID_PRODUCT' }

    const current = products.value[index]
    const result = validateProductPayload(
      { ...current, ...updatedData },
      { mode: 'edit', currentId: current.id },
    )
    if (!result.ok) return { success: false, reason: result.reason }

    let slug = current.slug
    if (result.value.slug && result.value.slug !== current.slug) {
      const duplicate = products.value.some(
        (product) => product.id !== id && product.slug === result.value.slug,
      )
      if (duplicate) return { success: false, reason: 'DUPLICATE_SLUG' }
      slug = result.value.slug
    }

    const updated = { id: current.id, ...result.value, slug }
    products.value.splice(index, 1, updated)
    return { success: true, product: updated }
  }

  function deleteProduct(id) {
    const index = products.value.findIndex((product) => product.id === id)
    if (index === -1) return { success: false, reason: 'PRODUCT_NOT_FOUND' }
    products.value.splice(index, 1)
    return { success: true, id }
  }

  function toggleProductActive(id) {
    const product = getProductById(id)
    if (!product) return { success: false, reason: 'PRODUCT_NOT_FOUND' }
    product.isActive = !product.isActive
    return { success: true, product }
  }

  function setSearchQuery(query) {
    searchQuery.value = typeof query === 'string' ? query : ''
    return { success: true }
  }

  function setCategoryFilter(categoryId) {
    if (categoryId === DEFAULT_CATEGORY_FILTER || categoryId === null || categoryId === '') {
      selectedCategory.value = DEFAULT_CATEGORY_FILTER
      return { success: true }
    }
    if (!CATEGORY_IDS.includes(categoryId)) return { success: false, reason: 'INVALID_CATEGORY' }
    selectedCategory.value = categoryId
    return { success: true }
  }

  function setSortBy(sortOption) {
    if (!SORT_VALUES.includes(sortOption)) return { success: false, reason: 'INVALID_SORT' }
    sortBy.value = sortOption
    return { success: true }
  }

  function resetFilters() {
    searchQuery.value = ''
    selectedCategory.value = DEFAULT_CATEGORY_FILTER
    sortBy.value = DEFAULT_SORT
    return { success: true }
  }

  return {
    products,
    searchQuery,
    selectedCategory,
    sortBy,
    activeProducts,
    featuredProducts,
    filteredProducts,
    getProductById,
    getProductBySlug,
    addProduct,
    updateProduct,
    deleteProduct,
    toggleProductActive,
    setSearchQuery,
    setCategoryFilter,
    setSortBy,
    resetFilters,
  }
})
