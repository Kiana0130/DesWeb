import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'

import { DEFAULT_ORDER_STATUS } from '@/data/orderStatus'
import { SEED_ORDERS } from '@/data/seedOrders'
import { useProductStore } from '@/stores/products'
import { generateOrderId } from '@/utils/id'
import {
  ORDER_STATUS_VALUES,
  isPlainObject,
  sanitizeOrders,
  toPositiveInteger,
} from '@/utils/schemas'
import { STORAGE_KEYS, readStorage, writeStorage } from '@/utils/storage'

export const DEFAULT_STATUS_FILTER = 'all'

function cloneSeedOrders() {
  return SEED_ORDERS.map((order) => ({
    ...order,
    items: order.items.map((item) => ({ ...item })),
  }))
}

function loadOrders() {
  const stored = readStorage(STORAGE_KEYS.orders, null)
  if (Array.isArray(stored)) {
    const cleaned = sanitizeOrders(stored)
    // Array kosong yang tersimpan sengaja tetap valid; array yang seluruh isinya
    // rusak dianggap tidak valid sehingga jatuh kembali ke seed.
    if (stored.length === 0 || cleaned.length > 0) return cleaned
  }
  return cloneSeedOrders()
}

export const useOrderStore = defineStore('orders', () => {
  const productStore = useProductStore()
  const orders = ref(loadOrders())
  const searchQuery = ref('')
  const selectedStatus = ref(DEFAULT_STATUS_FILTER)

  const totalOrders = computed(() => orders.value.length)
  const newOrders = computed(() => orders.value.filter((order) => order.status === 'baru'))
  const processingOrders = computed(() =>
    orders.value.filter((order) => order.status === 'diproses'),
  )
  const completedOrders = computed(() => orders.value.filter((order) => order.status === 'selesai'))

  const filteredOrders = computed(() => {
    const query = searchQuery.value.trim().toLowerCase()
    const status = selectedStatus.value

    return orders.value.filter((order) => {
      if (status !== DEFAULT_STATUS_FILTER && order.status !== status) return false
      if (!query) return true
      const haystack = [order.id, order.customerName, order.customerPhone].join(' ').toLowerCase()
      return haystack.includes(query)
    })
  })

  watch(
    orders,
    (value) => {
      writeStorage(STORAGE_KEYS.orders, value)
    },
    { deep: true, flush: 'sync' },
  )

  function getOrderById(id) {
    return orders.value.find((order) => order.id === id) ?? null
  }

  function createOrder(orderData) {
    if (!isPlainObject(orderData)) return { success: false, reason: 'INVALID_ORDER' }

    const customerName =
      typeof orderData.customerName === 'string' ? orderData.customerName.trim() : ''
    if (!customerName) return { success: false, reason: 'INVALID_CUSTOMER_NAME' }

    const customerPhone =
      typeof orderData.customerPhone === 'string' ? orderData.customerPhone.trim() : ''
    if (!customerPhone) return { success: false, reason: 'INVALID_CUSTOMER_PHONE' }

    const pickupTime = typeof orderData.pickupTime === 'string' ? orderData.pickupTime.trim() : ''
    const note = typeof orderData.note === 'string' ? orderData.note.trim() : ''

    const rawItems = Array.isArray(orderData.items) ? orderData.items : []
    if (rawItems.length === 0) return { success: false, reason: 'EMPTY_ORDER' }

    const aggregated = new Map()
    for (const rawItem of rawItems) {
      if (!isPlainObject(rawItem)) return { success: false, reason: 'INVALID_ITEM' }
      const productId = typeof rawItem.productId === 'string' ? rawItem.productId.trim() : ''
      if (!productId) return { success: false, reason: 'INVALID_ITEM' }
      const qty = toPositiveInteger(rawItem.qty)
      if (qty === null) return { success: false, reason: 'INVALID_QTY', productId }
      aggregated.set(productId, (aggregated.get(productId) ?? 0) + qty)
    }

    const snapshotItems = []
    for (const [productId, qty] of aggregated) {
      const product = productStore.getProductById(productId)
      if (!product) return { success: false, reason: 'PRODUCT_NOT_FOUND', productId }
      if (!product.isActive) return { success: false, reason: 'PRODUCT_INACTIVE', productId }
      if (product.stock <= 0) return { success: false, reason: 'OUT_OF_STOCK', productId }
      if (qty > product.stock) {
        return {
          success: false,
          reason: 'INSUFFICIENT_STOCK',
          productId,
          availableStock: product.stock,
        }
      }
      snapshotItems.push({
        productId,
        name: product.name,
        price: product.price,
        qty,
        subtotal: product.price * qty,
      })
    }

    // Total selalu dihitung ulang dari snapshot item, bukan dari input halaman.
    const subtotal = snapshotItems.reduce((sum, item) => sum + item.subtotal, 0)

    const order = {
      id: generateOrderId(orders.value),
      customerName,
      customerPhone,
      items: snapshotItems,
      subtotal,
      total: subtotal,
      pickupTime,
      note,
      status: DEFAULT_ORDER_STATUS,
      createdAt: new Date().toISOString(),
    }

    // Stok tidak dikurangi otomatis; admin mengelola stok secara manual.
    orders.value.unshift(order)
    return { success: true, order }
  }

  function updateOrderStatus(orderId, newStatus) {
    const order = getOrderById(orderId)
    if (!order) return { success: false, reason: 'ORDER_NOT_FOUND' }
    if (!ORDER_STATUS_VALUES.includes(newStatus)) {
      return { success: false, reason: 'INVALID_STATUS' }
    }
    if (order.status === newStatus) return { success: true, order }

    order.status = newStatus
    return { success: true, order }
  }

  function setSearchQuery(query) {
    searchQuery.value = typeof query === 'string' ? query : ''
    return { success: true }
  }

  function setStatusFilter(status) {
    if (status === DEFAULT_STATUS_FILTER || status === null || status === '') {
      selectedStatus.value = DEFAULT_STATUS_FILTER
      return { success: true }
    }
    if (!ORDER_STATUS_VALUES.includes(status)) return { success: false, reason: 'INVALID_STATUS' }
    selectedStatus.value = status
    return { success: true }
  }

  function resetFilters() {
    searchQuery.value = ''
    selectedStatus.value = DEFAULT_STATUS_FILTER
    return { success: true }
  }

  return {
    orders,
    searchQuery,
    selectedStatus,
    totalOrders,
    newOrders,
    processingOrders,
    completedOrders,
    filteredOrders,
    getOrderById,
    createOrder,
    updateOrderStatus,
    setSearchQuery,
    setStatusFilter,
    resetFilters,
  }
})
