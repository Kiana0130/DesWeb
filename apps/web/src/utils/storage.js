/**
 * Helper LocalStorage dengan prefix `cahayamaspul:`.
 *
 * CATATAN ARSITEKTUR FASE 3:
 * - LocalStorage TIDAK lagi digunakan untuk data operasional (produk, pesanan,
 *   stok, maupun sesi admin). Seluruh data operasional bersumber dari backend API.
 * - Hanya `cartDraft` yang disimpan sementara sebagai draft pilihan pelanggan
 *   (bukan sumber kebenaran stok/harga/transaksi; selalu divalidasi ulang ke API).
 */
export const STORAGE_PREFIX = 'cahayamaspul:'

export const STORAGE_KEYS = Object.freeze({
  cartDraft: `${STORAGE_PREFIX}cart-draft`,
})

const LEGACY_OPERATIONAL_KEYS = Object.freeze([
  `${STORAGE_PREFIX}products`,
  `${STORAGE_PREFIX}orders`,
  `${STORAGE_PREFIX}admin-session`,
  `${STORAGE_PREFIX}cart`,
])

function getStorage() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    const probeKey = `${STORAGE_PREFIX}__probe__`
    window.localStorage.setItem(probeKey, '1')
    window.localStorage.removeItem(probeKey)
    return window.localStorage
  } catch {
    return null
  }
}

export function isStorageAvailable() {
  return getStorage() !== null
}

export function readStorage(key, fallback = null) {
  const storage = getStorage()
  if (!storage) return fallback
  try {
    const raw = storage.getItem(key)
    if (raw === null) return fallback
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

export function writeStorage(key, value) {
  const storage = getStorage()
  if (!storage) return false
  try {
    storage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function removeStorage(key) {
  const storage = getStorage()
  if (!storage) return false
  try {
    storage.removeItem(key)
    return true
  } catch {
    return false
  }
}

/**
 * Membersihkan key LocalStorage demo/operasional lama dari versi pra-Fase 3
 * tanpa menyentuh preferensi UI non-sensitif atau draft keranjang baru.
 */
export function clearLegacyOperationalStorage() {
  for (const key of LEGACY_OPERATIONAL_KEYS) {
    removeStorage(key)
  }
}
