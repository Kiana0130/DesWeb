/**
 * Status pesanan web, status pembayaran, dan status reservasi stok
 * sesuai kontrak API & ERD v1.5 Cahaya Maspul.
 */
export const ORDER_STATUSES = Object.freeze([
  { value: 'baru', label: 'Pesanan Baru' },
  { value: 'diproses', label: 'Diproses' },
  { value: 'siap_diambil', label: 'Siap Diambil' },
  { value: 'selesai', label: 'Selesai' },
  { value: 'dibatalkan', label: 'Dibatalkan' },
])

export const PAYMENT_STATUSES = Object.freeze([
  { value: 'unpaid', label: 'Belum Dibayar' },
  { value: 'partially_paid', label: 'Dibayar Sebagian' },
  { value: 'paid', label: 'Lunas' },
  { value: 'partially_refunded', label: 'Refund Sebagian' },
  { value: 'refunded', label: 'Refund Penuh' },
])

export const PAYMENT_METHODS = Object.freeze([
  { value: 'CASH', label: 'Tunai' },
  { value: 'BANK_TRANSFER', label: 'Transfer Bank' },
  { value: 'QRIS_MANUAL', label: 'QRIS Manual' },
])

/** Transisi status pesanan website yang diizinkan backend. */
export const ALLOWED_WEB_ORDER_TRANSITIONS = Object.freeze({
  baru: ['diproses', 'dibatalkan'],
  diproses: ['siap_diambil', 'dibatalkan'],
  siap_diambil: ['selesai', 'dibatalkan'],
  selesai: [],
  dibatalkan: [],
})

export const DEFAULT_ORDER_STATUS = 'baru'

export function findOrderStatus(value) {
  return ORDER_STATUSES.find((status) => status.value === value) ?? null
}

export function getOrderStatusLabel(value) {
  return findOrderStatus(value)?.label ?? value
}

export function getPaymentStatusLabel(value) {
  return PAYMENT_STATUSES.find((status) => status.value === value)?.label ?? value
}

export function getPaymentMethodLabel(value) {
  return PAYMENT_METHODS.find((method) => method.value === value)?.label ?? value
}

/**
 * Menurunkan status reservasi stok secara deterministik dari field backend
 * (`order.stockReserved` & `order.orderStatus`) tanpa menebak.
 */
export function getReservationInfo(order) {
  if (!order) {
    return { code: 'NONE', label: 'Belum direservasi', tone: 'neutral' }
  }
  if (order.orderStatus === 'selesai') {
    return { code: 'FULFILLED', label: 'Sudah dipenuhi (stok keluar)', tone: 'success' }
  }
  if (order.orderStatus === 'dibatalkan') {
    return order.processedAt
      ? { code: 'RELEASED', label: 'Sudah dilepaskan (dibatalkan)', tone: 'danger' }
      : { code: 'NONE', label: 'Belum pernah direservasi', tone: 'neutral' }
  }
  if (order.stockReserved) {
    return { code: 'RESERVED', label: 'Sudah direservasi', tone: 'info' }
  }
  return { code: 'NONE', label: 'Belum direservasi', tone: 'warning' }
}
