/**
 * Formatter mata uang Rupiah (locale id-ID, tanpa desimal).
 * Contoh: 70000 -> "Rp70.000", 17500 -> "Rp17.500".
 */
const rupiahFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
})

export function formatRupiah(value) {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return 'Rp0'
  return rupiahFormatter.format(amount).replace(/\u00a0/g, '')
}

export function useFormatRupiah() {
  return { formatRupiah }
}
