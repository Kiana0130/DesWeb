/**
 * Helper pesan dan tautan WhatsApp.
 * Nomor WhatsApp toko WAJIB berasal dari backend (`GET /api/v1/public/store-profile`)
 * dan tidak pernah memakai angka hardcoded/demo.
 */
import { formatRupiah } from '@/composables/useFormatRupiah'
import { formatQty } from '@/utils/decimal'
import { STORE_BRAND_FALLBACK } from '@/data/store'

const MIN_DIGITS = 10
const MAX_DIGITS = 15

export function formatWhatsAppNumber(phone) {
  if (!phone) return null
  const digits = String(phone).replace(/\D/g, '')
  if (!digits) return null

  let normalized = digits
  if (normalized.startsWith('0')) {
    normalized = `62${normalized.slice(1)}`
  }

  if (normalized.length < MIN_DIGITS || normalized.length > MAX_DIGITS) return null
  return normalized
}

export function isWhatsAppConfigured(phone) {
  return formatWhatsAppNumber(phone) !== null
}

export function buildOrderMessage(orderPayload, storeName = STORE_BRAND_FALLBACK.storeName) {
  const order = orderPayload?.order ?? orderPayload ?? {}
  const items = Array.isArray(orderPayload?.items)
    ? orderPayload.items
    : Array.isArray(order?.items)
      ? order.items
      : []

  const orderNumber = order.orderNumber ?? order.id ?? '-'
  const totalAmount = order.totalAmount ?? order.total ?? 0
  const subtotalAmount = order.subtotalAmount ?? order.subtotal ?? totalAmount
  const pickupTime = order.pickupTimeNote ?? order.pickupTime ?? ''
  const note = order.customerNote ?? order.note ?? ''

  const lines = [
    `Halo ${storeName}, saya baru membuat pesanan:`,
    `No. Pesanan: ${orderNumber}`,
    `Nama: ${order.customerName ?? '-'}`,
    `No. WhatsApp: ${order.customerPhone ?? '-'}`,
    '',
    'Daftar Pesanan:',
  ]

  items.forEach((item, index) => {
    const name = item.productNameSnapshot ?? item.name ?? 'Produk'
    const unitName = item.unitNameSnapshot ?? item.unit ?? ''
    const qty = formatQty(item.qty)
    const price = Number(item.unitPriceSnapshot ?? item.price) || 0
    const lineTotal = Number(item.lineSubtotal ?? item.subtotal) || 0
    lines.push(
      `${index + 1}. ${name}${unitName ? ` (${unitName})` : ''} — ${qty} × ${formatRupiah(price)} = ${formatRupiah(lineTotal)}`,
    )
  })

  lines.push(
    '',
    `Subtotal: ${formatRupiah(subtotalAmount)}`,
    'Pengambilan: di toko',
    `Total: ${formatRupiah(totalAmount)}`,
  )

  if (pickupTime) lines.push(`Waktu ambil: ${pickupTime}`)
  if (note) lines.push(`Catatan: ${note}`)

  lines.push('', 'Mohon konfirmasi ketersediaan stok dan waktu pengambilan. Terima kasih.')
  return lines.join('\n')
}

export function buildWhatsAppUrl(message, phone) {
  const number = formatWhatsAppNumber(phone)
  if (!number) return null
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`
}

export function buildOrderWhatsAppUrl(orderPayload, phone, storeName) {
  if (!isWhatsAppConfigured(phone)) return null
  return buildWhatsAppUrl(buildOrderMessage(orderPayload, storeName), phone)
}

export function useWhatsApp() {
  return {
    isWhatsAppConfigured,
    formatWhatsAppNumber,
    buildOrderMessage,
    buildWhatsAppUrl,
    buildOrderWhatsAppUrl,
  }
}
