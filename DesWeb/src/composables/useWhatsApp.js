/**
 * Helper pesan dan tautan WhatsApp.
 *
 * Nomor WhatsApp toko dibaca dari `STORE_PROFILE.whatsapp`. Selama nilainya
 * belum dikonfigurasi, helper mengembalikan `null` dan pemesanan tetap dapat
 * disimulasikan secara lokal tanpa membuka tautan WhatsApp.
 */
import { STORE_PROFILE } from '@/data/store'
import { formatRupiah } from '@/composables/useFormatRupiah'

const MIN_DIGITS = 10
const MAX_DIGITS = 15

/** Normalisasi nomor ke format internasional tanpa "+" (mis. 0812... -> 62812...). */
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

export function isWhatsAppConfigured(phone = STORE_PROFILE.whatsapp) {
  return formatWhatsAppNumber(phone) !== null
}

export function buildOrderMessage(order) {
  const items = Array.isArray(order?.items) ? order.items : []
  const lines = [
    `Halo ${STORE_PROFILE.name}, saya ingin memesan:`,
    `No. Pesanan: ${order?.id ?? '-'}`,
    `Nama: ${order?.customerName ?? '-'}`,
    `No. WhatsApp: ${order?.customerPhone ?? '-'}`,
    '',
    'Daftar Pesanan:',
  ]

  items.forEach((item, index) => {
    const qty = Number(item.qty) || 0
    const price = Number(item.price) || 0
    const lineTotal = Number(item.subtotal) || price * qty
    lines.push(
      `${index + 1}. ${item.name} — ${qty} x ${formatRupiah(price)} = ${formatRupiah(lineTotal)}`,
    )
  })

  lines.push(
    '',
    `Subtotal: ${formatRupiah(order?.subtotal)}`,
    'Pengambilan: di toko',
    `Total: ${formatRupiah(order?.total)}`,
  )

  if (order?.pickupTime) lines.push(`Waktu ambil: ${order.pickupTime}`)
  if (order?.note) lines.push(`Catatan: ${order.note}`)

  lines.push('', 'Mohon konfirmasi ketersediaan stok dan waktu pengambilan. Terima kasih.')
  return lines.join('\n')
}

export function buildWhatsAppUrl(message, phone = STORE_PROFILE.whatsapp) {
  const number = formatWhatsAppNumber(phone)
  if (!number) return null
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`
}

export function buildOrderWhatsAppUrl(order, phone = STORE_PROFILE.whatsapp) {
  return buildWhatsAppUrl(buildOrderMessage(order), phone)
}

export function useWhatsApp() {
  return {
    isConfigured: isWhatsAppConfigured(),
    formatWhatsAppNumber,
    buildOrderMessage,
    buildWhatsAppUrl,
    buildOrderWhatsAppUrl,
  }
}
