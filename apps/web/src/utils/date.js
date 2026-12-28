/**
 * Formatter tanggal dan waktu operasional Cahaya Maspul dalam zona waktu
 * Asia/Makassar (WITA, UTC+08:00) sesuai aturan bisnis v1.5.
 */
export const STORE_TIMEZONE = 'Asia/Makassar'

const dateTimeFormatter = new Intl.DateTimeFormat('id-ID', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: STORE_TIMEZONE,
})

const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: STORE_TIMEZONE,
})

const isoDatePartsFormatter = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: STORE_TIMEZONE,
})

function toDate(value) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatDateTimeWita(value, { withZoneLabel = true } = {}) {
  const date = toDate(value)
  if (!date) return '—'
  const formatted = dateTimeFormatter.format(date)
  return withZoneLabel ? `${formatted} WITA` : formatted
}

export function formatDateWita(value) {
  const date = toDate(value)
  if (!date) return '—'
  return dateFormatter.format(date)
}

/** Alias kompatibilitas — seluruh format tanggal/waktu memakai Asia/Makassar (WITA). */
export function formatOrderDateTime(value) {
  return formatDateTimeWita(value)
}

export function formatOrderDate(value) {
  return formatDateWita(value)
}

/** Mengembalikan tanggal hari ini dalam format YYYY-MM-DD menurut zona Asia/Makassar. */
export function todayWitaDateInput(date = new Date()) {
  const valid = toDate(date)
  if (!valid) return ''
  return isoDatePartsFormatter.format(valid)
}
