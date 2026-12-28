import { apiClient } from '@/api/httpClient'
import { generateIdempotencyKey } from '@/api/idempotency'

export const posApi = {
  listPosSales({ page = 1, limit = 20 } = {}) {
    return apiClient.get('/pos/sales', {
      query: { page, limit },
    })
  },

  getPosSaleReceipt(saleId) {
    return apiClient.get(`/pos/sales/${encodeURIComponent(saleId)}/receipt`)
  },

  createPosSaleReturn(saleId, payload, idempotencyKey = generateIdempotencyKey()) {
    return apiClient.post(`/pos/sales/${encodeURIComponent(saleId)}/returns`, payload, {
      idempotencyKey,
    })
  },
}
