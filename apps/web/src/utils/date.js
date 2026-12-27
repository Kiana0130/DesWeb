/**
 * Formatter tanggal/waktu pesanan dalam locale Indonesia (zona WIB agar
 * konsisten dengan data seed yang memakai offset +07:00).
 */
const dateTimeFormatter = new Intl.DateTimeFormat('id-ID', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Jakarta',
})

const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Jakarta',
})

function toDate(value) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatOrderDateTime(value) {
  const date = toDate(value)
  if (!date) return '—'
  return dateTimeFormatter.format(date)
}

export function formatOrderDate(value) {
  const date = toDate(value)
  if (!date) return '—'
  return dateFormatter.format(date)
}
