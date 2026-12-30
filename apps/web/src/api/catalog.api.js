import { apiClient } from '@/api/httpClient'

export const catalogApi = {
  // Categories
  listCategories() {
    return apiClient.get('/categories')
  },

  createCategory(payload) {
    return apiClient.post('/categories', payload)
  },

  updateCategory(id, payload) {
    return apiClient.patch(`/categories/${encodeURIComponent(id)}`, payload)
  },

  // Products
  listProducts({ q, category, featured, isActive, sort, page = 1, limit = 20 } = {}) {
    const safeLimit = Math.min(100, Math.max(1, Math.trunc(Number(limit) || 20)))
    return apiClient.get('/products', {
      query: {
        q: q?.trim() || undefined,
        category: category && category !== 'all' ? category : undefined,
        featured: typeof featured === 'boolean' ? String(featured) : undefined,
        isActive: typeof isActive === 'boolean' ? String(isActive) : undefined,
        sort: sort || undefined,
        page,
        limit: safeLimit,
      },
    })
  },

  /**
   * Memuat seluruh produk dengan paginasi aman (maks 100 per halaman sesuai batas DTO backend).
   */
  async listAllProducts({ q, category, featured, isActive, sort, maxPages = 20 } = {}) {
    const allItems = []
    let page = 1
    let lastRes = null

    while (page <= maxPages) {
      const res = await this.listProducts({
        q,
        category,
        featured,
        isActive,
        sort,
        page,
        limit: 100,
      })
      lastRes = res
      const batch = Array.isArray(res.data) ? res.data : []
      allItems.push(...batch)
      const totalPages = res.pagination?.totalPages ?? 1
      if (page >= totalPages || batch.length < 100) break
      page += 1
    }

    return {
      ...(lastRes ?? { meta: null, status: 200 }),
      data: allItems,
      pagination: {
        page: 1,
        limit: 100,
        totalItems: allItems.length,
        totalPages: 1,
      },
    }
  },

  createProduct(payload) {
    return apiClient.post('/products', payload)
  },

  updateProduct(id, payload) {
    return apiClient.patch(`/products/${encodeURIComponent(id)}`, payload)
  },

  deleteProduct(id) {
    return apiClient.delete(`/products/${encodeURIComponent(id)}`)
  },

  uploadProductImage(productId, file) {
    const formData = new FormData()
    formData.append('file', file)
    return apiClient.post(`/products/${encodeURIComponent(productId)}/image`, formData, {
      timeout: 30_000,
    })
  },

  deleteProductImage(productId) {
    return apiClient.delete(`/products/${encodeURIComponent(productId)}/image`)
  },

  // Product Units & Price Histories
  createProductUnit(productId, payload) {
    return apiClient.post(`/products/${encodeURIComponent(productId)}/units`, payload)
  },

  updateProductUnit(unitId, payload) {
    return apiClient.patch(`/product-units/${encodeURIComponent(unitId)}`, payload)
  },

  listPriceHistories(unitId) {
    return apiClient.get(`/product-units/${encodeURIComponent(unitId)}/price-histories`)
  },

  // Product Codes (Factory Barcode / Internal QR)
  createProductCode(unitId, payload) {
    return apiClient.post(`/product-units/${encodeURIComponent(unitId)}/codes`, payload)
  },

  updateProductCode(codeId, payload) {
    return apiClient.patch(`/product-codes/${encodeURIComponent(codeId)}`, payload)
  },

  deactivateProductCode(codeId) {
    return apiClient.delete(`/product-codes/${encodeURIComponent(codeId)}`)
  },
}
