/**
 * Helper LocalStorage dengan prefix `cahayamaspul:`.
 *
 * Semua fungsi aman dipanggil saat LocalStorage tidak tersedia (SSR, mode
 * privat, atau penyimpanan penuh): pembacaan mengembalikan fallback dan
 * penulisan mengembalikan `false` tanpa melempar error.
 */
export const STORAGE_PREFIX = 'cahayamaspul:'

export const STORAGE_KEYS = Object.freeze({
  products: `${STORAGE_PREFIX}products`,
  cart: `${STORAGE_PREFIX}cart`,
  orders: `${STORAGE_PREFIX}orders`,
  adminSession: `${STORAGE_PREFIX}admin-session`,
})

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
