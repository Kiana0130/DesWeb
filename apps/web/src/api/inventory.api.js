import { apiClient } from '@/api/httpClient'
import { generateIdempotencyKey } from '@/api/idempotency'

export const inventoryApi = {
  // Stock Pools
  listStockPools() {
    return apiClient.get('/stock-pools')
  },

  createStockPool(productId, payload) {
    return apiClient.post(`/products/${encodeURIComponent(productId)}/stock-pools`, payload)
  },

  updateStockPool(poolId, payload) {
    return apiClient.patch(`/stock-pools/${encodeURIComponent(poolId)}`, payload)
  },

  // Stock Mutations (all require Idempotency-Key UUID v4)
  recordOpeningBalance(payload, idempotencyKey = generateIdempotencyKey()) {
    return apiClient.post('/inventory/opening-balance', payload, { idempotencyKey })
  },

  recordStockAdjustment(payload, idempotencyKey = generateIdempotencyKey()) {
    return apiClient.post('/inventory/adjustments', payload, { idempotencyKey })
  },

  recordPackageBreak(payload, idempotencyKey = generateIdempotencyKey()) {
    return apiClient.post('/inventory/package-breaks', payload, { idempotencyKey })
  },

  // Read & Reconciliation
  listStockMovements({ stockPoolId, movementType, from, to, page = 1, limit = 20 } = {}) {
    return apiClient.get('/inventory/movements', {
      query: {
        stockPoolId: stockPoolId || undefined,
        movementType: movementType || undefined,
        from: from || undefined,
        to: to || undefined,
        page,
        limit,
      },
    })
  },

  listLowStock() {
    return apiClient.get('/inventory/low-stock')
  },

  listShoppingList() {
    return apiClient.get('/inventory/shopping-list')
  },

  reconcileInventory(payload = {}) {
    const body = payload?.stockPoolId ? { stockPoolId: payload.stockPoolId } : {}
    return apiClient.post('/inventory/reconcile', body)
  },

  // Purchases
  listPurchases() {
    return apiClient.get('/purchases')
  },

  createPurchase(payload) {
    return apiClient.post('/purchases', payload)
  },

  receivePurchase(purchaseId, idempotencyKey = generateIdempotencyKey()) {
    return apiClient.post(
      `/purchases/${encodeURIComponent(purchaseId)}/receive`,
      {},
      { idempotencyKey },
    )
  },
}
