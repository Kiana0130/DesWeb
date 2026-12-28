import { apiClient } from '@/api/httpClient'
import { generateIdempotencyKey } from '@/api/idempotency'

export const ordersApi = {
  /**
   * Note: `ListWebOrdersQueryDto` strictly whitelists `q`, `orderStatus`, `paymentStatus`, `page`, `limit`.
   * Do NOT send unknown query parameters (rejected by `forbidNonWhitelisted: true`).
   */
  listWebOrders({ q, orderStatus, paymentStatus, page = 1, limit = 20 } = {}) {
    return apiClient.get('/web-orders', {
      query: {
        q: q?.trim() || undefined,
        orderStatus: orderStatus && orderStatus !== 'all' ? orderStatus : undefined,
        paymentStatus: paymentStatus && paymentStatus !== 'all' ? paymentStatus : undefined,
        page,
        limit,
      },
    })
  },

  getWebOrderDetail(orderId) {
    return apiClient.get(`/web-orders/${encodeURIComponent(orderId)}`)
  },

  updateWebOrderStatus(orderId, payload, idempotencyKey = generateIdempotencyKey()) {
    return apiClient.patch(`/web-orders/${encodeURIComponent(orderId)}/status`, payload, {
      idempotencyKey,
    })
  },

  recordWebOrderPayment(orderId, payload, idempotencyKey = generateIdempotencyKey()) {
    return apiClient.post(`/web-orders/${encodeURIComponent(orderId)}/payments`, payload, {
      idempotencyKey,
    })
  },

  confirmPayment(paymentId, idempotencyKey = generateIdempotencyKey()) {
    return apiClient.patch(
      `/payments/${encodeURIComponent(paymentId)}/confirm`,
      {},
      { idempotencyKey },
    )
  },

  cancelPayment(paymentId, payload, idempotencyKey = generateIdempotencyKey()) {
    return apiClient.patch(`/payments/${encodeURIComponent(paymentId)}/cancel`, payload, {
      idempotencyKey,
    })
  },
}
