import { apiClient } from '@/api/httpClient'

export const publicApi = {
  getStoreProfile() {
    return apiClient.get('/public/store-profile', { skipAuth: true, skipRefresh: true })
  },

  getCategories() {
    return apiClient.get('/public/categories', { skipAuth: true, skipRefresh: true })
  },

  getProducts({ q, category, featured, sort, page = 1, limit = 20 } = {}) {
    return apiClient.get('/public/products', {
      skipAuth: true,
      skipRefresh: true,
      query: {
        q: q?.trim() || undefined,
        category: category && category !== 'all' ? category : undefined,
        featured: featured === true ? 'true' : undefined,
        sort: sort || undefined,
        page,
        limit,
      },
    })
  },

  getProductDetail(idOrSlug) {
    return apiClient.get(`/public/products/${encodeURIComponent(String(idOrSlug))}`, {
      skipAuth: true,
      skipRefresh: true,
    })
  },

  createWebOrder(payload, idempotencyKey) {
    return apiClient.post('/public/web-orders', payload, {
      skipAuth: true,
      skipRefresh: true,
      idempotencyKey,
    })
  },
}
