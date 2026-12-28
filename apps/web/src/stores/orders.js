import { ref } from 'vue'
import { defineStore } from 'pinia'

import { generateIdempotencyKey, mapApiErrorMessage, ordersApi } from '@/api'

export const DEFAULT_STATUS_FILTER = 'all'

export const useOrderStore = defineStore('orders', () => {
  const orders = ref([])
  const loading = ref(false)
  const error = ref('')
  const stale = ref(false)
  const pagination = ref({
    page: 1,
    limit: 20,
    totalItems: 0,
    totalPages: 0,
  })

  const searchQuery = ref('')
  const selectedStatus = ref(DEFAULT_STATUS_FILTER)
  const selectedPaymentStatus = ref(DEFAULT_STATUS_FILTER)

  const selectedDetail = ref(null)
  const detailLoading = ref(false)
  const detailError = ref('')

  async function fetchOrders({ page = 1, limit = 20 } = {}) {
    loading.value = true
    error.value = ''
    try {
      const res = await ordersApi.listWebOrders({
        q: searchQuery.value.trim() || undefined,
        orderStatus: selectedStatus.value !== DEFAULT_STATUS_FILTER ? selectedStatus.value : undefined,
        paymentStatus:
          selectedPaymentStatus.value !== DEFAULT_STATUS_FILTER
            ? selectedPaymentStatus.value
            : undefined,
        page,
        limit,
      })
      orders.value = Array.isArray(res.data) ? res.data : []
      pagination.value = res.pagination ?? {
        page,
        limit,
        totalItems: orders.value.length,
        totalPages: orders.value.length > 0 ? 1 : 0,
      }
      stale.value = false
      return orders.value
    } catch (err) {
      error.value = mapApiErrorMessage(err, 'Gagal memuat daftar pesanan.')
      if (orders.value.length > 0) stale.value = true
      return orders.value
    } finally {
      loading.value = false
    }
  }

  async function fetchOrderDetail(orderId) {
    detailLoading.value = true
    detailError.value = ''
    try {
      const res = await ordersApi.getWebOrderDetail(orderId)
      selectedDetail.value = res.data
      // Sinkronkan ringkasan di daftar bila barisnya ada
      const idx = orders.value.findIndex((o) => o.id === orderId)
      if (idx !== -1 && res.data?.order) {
        orders.value.splice(idx, 1, res.data.order)
      }
      return res.data
    } catch (err) {
      detailError.value = mapApiErrorMessage(err, 'Gagal memuat detail pesanan.')
      throw err
    } finally {
      detailLoading.value = false
    }
  }

  async function updateOrderStatus(orderId, { orderStatus, cancellationReason } = {}) {
    const idempotencyKey = generateIdempotencyKey()
    const payload = { orderStatus }
    if (orderStatus === 'dibatalkan' && cancellationReason?.trim()) {
      payload.cancellationReason = cancellationReason.trim()
    }

    const res = await ordersApi.updateWebOrderStatus(orderId, payload, idempotencyKey)
    await fetchOrderDetail(orderId)
    return res.data
  }

  async function recordPayment(orderId, payload) {
    const idempotencyKey = generateIdempotencyKey()
    const res = await ordersApi.recordWebOrderPayment(orderId, payload, idempotencyKey)
    await fetchOrderDetail(orderId)
    return res.data
  }

  async function confirmPayment(orderId, paymentId) {
    const idempotencyKey = generateIdempotencyKey()
    const res = await ordersApi.confirmPayment(paymentId, idempotencyKey)
    await fetchOrderDetail(orderId)
    return res.data
  }

  async function cancelPayment(orderId, paymentId, reason) {
    const idempotencyKey = generateIdempotencyKey()
    const res = await ordersApi.cancelPayment(paymentId, { reason }, idempotencyKey)
    await fetchOrderDetail(orderId)
    return res.data
  }

  function resetFilters() {
    searchQuery.value = ''
    selectedStatus.value = DEFAULT_STATUS_FILTER
    selectedPaymentStatus.value = DEFAULT_STATUS_FILTER
  }

  return {
    orders,
    loading,
    error,
    stale,
    pagination,
    searchQuery,
    selectedStatus,
    selectedPaymentStatus,
    selectedDetail,
    detailLoading,
    detailError,
    fetchOrders,
    fetchOrderDetail,
    updateOrderStatus,
    recordPayment,
    confirmPayment,
    cancelPayment,
    resetFilters,
  }
})
