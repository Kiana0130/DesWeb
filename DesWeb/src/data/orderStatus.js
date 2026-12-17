/**
 * Status pesanan resmi — dipakai di form pemesanan, modal detail, dan filter admin.
 * `value` adalah nilai internal yang disimpan; `label` adalah teks yang ditampilkan.
 */
export const ORDER_STATUSES = Object.freeze([
  { value: 'baru', label: 'Pesanan Baru' },
  { value: 'diproses', label: 'Diproses' },
  { value: 'siap_diambil', label: 'Siap Diambil' },
  { value: 'selesai', label: 'Selesai' },
  { value: 'dibatalkan', label: 'Dibatalkan' },
])

export const DEFAULT_ORDER_STATUS = 'baru'

export function findOrderStatus(value) {
  return ORDER_STATUSES.find((status) => status.value === value) ?? null
}

export function getOrderStatusLabel(value) {
  return findOrderStatus(value)?.label ?? value
}
