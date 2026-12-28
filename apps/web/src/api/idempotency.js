/**
 * UUID v4 generator and single-operation idempotency key manager.
 *
 * Rules (v1.5 API specification):
 * - Every mutating endpoint that changes stock or money requires `Idempotency-Key` (UUID v4).
 * - One logical operation MUST reuse the SAME UUID v4 across retries (network timeout/retry).
 * - A new logical operation (or changed payload) MUST receive a fresh UUID v4.
 */
export function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }

  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * Maintains one UUID v4 per payload signature so retrying the exact same
 * operation reuses the same key, while changing the payload or resetting
 * allocates a fresh key.
 */
export function createOperationKeyManager() {
  let currentKey = null
  let currentFingerprint = null

  return {
    getKey(payload) {
      const fingerprint = JSON.stringify(payload ?? null)
      if (!currentKey || currentFingerprint !== fingerprint) {
        currentKey = generateIdempotencyKey()
        currentFingerprint = fingerprint
      }
      return currentKey
    },
    reset() {
      currentKey = null
      currentFingerprint = null
    },
    peek() {
      return currentKey
    },
  }
}
