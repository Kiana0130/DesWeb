/**
 * Helper kuantitas & desimal 3 angka di belakang koma (NUMERIC(14,3))
 * serta pembulatan integer Rupiah yang selaras dengan backend.
 */
export function parseQtyNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.trim().replace(',', '.'))
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

/** Konversi angka ke string 3 desimal untuk payload backend (`NUMERIC(14,3)`). */
export function toDecimal3String(value) {
  const num = parseQtyNumber(value)
  if (!Number.isFinite(num) || num < 0) return '0.000'
  return (Math.round(num * 1000) / 1000).toFixed(3)
}

/** Konversi angka ke string 4 desimal untuk modal (`NUMERIC(16,4)`). */
export function toDecimal4String(value) {
  const num = parseQtyNumber(value)
  if (!Number.isFinite(num) || num < 0) return '0.0000'
  return (Math.round(num * 10000) / 10000).toFixed(4)
}

/** Format tampilan kuantitas yang rapi (mis. "2.000" -> "2", "1.500" -> "1,5"). */
export function formatQty(value) {
  const num = parseQtyNumber(value)
  if (!Number.isFinite(num)) return '0'
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  }).format(Math.round(num * 1000) / 1000)
}

/** Hitung kapasitas maksimal unit jual berdasarkan `availableBaseQty` & `deductionQty`. */
export function computeMaxUnitQty(availableBaseQty, deductionQty, allowFractionalQty = false) {
  const avail = parseQtyNumber(availableBaseQty)
  const deduct = parseQtyNumber(deductionQty)
  if (avail <= 0 || deduct <= 0) return 0
  const raw = avail / deduct
  if (allowFractionalQty) {
    return Math.floor(raw * 1000 + 1e-9) / 1000
  }
  return Math.floor(raw + 1e-9)
}

/** Hitung estimasi subtotal baris dalam integer Rupiah (pembulatan half-up). */
export function computeLineSubtotalIdr(unitPrice, qty) {
  const price = Math.round(Number(unitPrice) || 0)
  const scaledQty = Math.round(parseQtyNumber(qty) * 1000)
  if (price <= 0 || scaledQty <= 0) return 0
  return Math.floor((price * scaledQty + 500) / 1000)
}
