import { apiClient } from '@/api/httpClient'

export const reportsApi = {
  getSalesSummary(params = {}) {
    return apiClient.get('/reports/sales-summary', { query: params })
  },

  getSalesByProduct(params = {}) {
    return apiClient.get('/reports/sales-by-product', { query: params })
  },

  getSalesByCashier(params = {}) {
    return apiClient.get('/reports/sales-by-cashier', { query: params })
  },

  getPaymentsCashFlow(params = {}) {
    return apiClient.get('/reports/payments-cash-flow', { query: params })
  },

  getHppGrossProfit(params = {}) {
    return apiClient.get('/reports/hpp-gross-profit', { query: params })
  },

  getInventoryValuation(params = {}) {
    return apiClient.get('/reports/inventory-valuation', { query: params })
  },

  getReconciliationStatus(params = {}) {
    return apiClient.get('/reports/reconciliation-status', { query: params })
  },

  listAuditLogs(params = {}) {
    return apiClient.get('/audit-logs', { query: params })
  },

  getAuditLogDetail(id) {
    return apiClient.get(`/audit-logs/${encodeURIComponent(id)}`)
  },

  getSystemMonitoring() {
    return apiClient.get('/health/monitoring')
  },
}
