/**
 * Standard API error wrapper & Indonesian message mapping for Cahaya Maspul Web.
 * Matches the backend GlobalExceptionFilter envelope:
 *   { error: { code, message, details?, requestId, timestamp } }
 */
export class ApiError extends Error {
  constructor({
    status = 0,
    code = 'UNKNOWN_ERROR',
    message = 'Terjadi kesalahan saat menghubungi server.',
    details = null,
    requestId = null,
    timestamp = null,
    isNetworkError = false,
    isTimeout = false,
    cause = undefined,
  } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
    this.requestId = requestId
    this.timestamp = timestamp
    this.isNetworkError = isNetworkError
    this.isTimeout = isTimeout
    if (cause !== undefined) this.cause = cause
  }
}

export function isApiError(error) {
  return error instanceof ApiError || (Boolean(error) && error.name === 'ApiError')
}

const CODE_MESSAGES = Object.freeze({
  NETWORK_ERROR: 'Tidak dapat terhubung ke server. Periksa koneksi internet Anda lalu coba lagi.',
  TIMEOUT: 'Permintaan ke server melebihi batas waktu. Silakan coba lagi.',
  VALIDATION_ERROR: 'Data yang dikirim belum valid. Periksa kembali kolom formulir.',
  UNAUTHORIZED: 'Sesi login tidak valid atau telah berakhir. Silakan masuk kembali.',
  TOKEN_EXPIRED: 'Sesi login telah kedaluwarsa. Silakan masuk kembali.',
  FORBIDDEN_ROLE: 'Akses ditolak. Halaman ini khusus untuk akun Owner.',
  DEVICE_NOT_ACTIVE: 'Perangkat POS belum aktif.',
  DEVICE_REVOKED: 'Perangkat POS telah dicabut aksesnya.',
  DEVICE_LIMIT_REACHED:
    'Batas maksimal perangkat POS aktif telah tercapai. Cabut perangkat lain atau naikkan kuota di Pengaturan.',
  INSUFFICIENT_STOCK: 'Stok tersedia tidak mencukupi untuk jumlah yang diminta.',
  IDEMPOTENCY_IN_PROGRESS:
    'Permintaan yang sama sedang diproses di server. Tunggu sebentar lalu coba lagi.',
  IDEMPOTENCY_KEY_CONFLICT:
    'Terjadi konflik kunci permintaan. Muat ulang halaman lalu coba kembali.',
  OVERPAYMENT_NOT_ALLOWED: 'Total pembayaran tidak boleh melebihi total tagihan pesanan.',
  INVALID_ORDER_TRANSITION: 'Perubahan status pesanan tidak diperbolehkan dari status saat ini.',
  RETURN_POLICY_VIOLATION: 'Retur/reversal tidak memenuhi kebijakan toko.',
  OWNER_PIN_NOT_SET: 'PIN persetujuan Owner belum diatur.',
  INVALID_OWNER_PIN: 'PIN Owner tidak valid.',
  RATE_LIMITED: 'Terlalu banyak percobaan dalam waktu singkat. Coba lagi beberapa saat lagi.',
  RESOURCE_NOT_FOUND: 'Data yang diminta tidak ditemukan.',
  PRODUCT_IN_USE:
    'Barang ini sudah pernah dipakai di transaksi penjualan/pesanan/pembelian sehingga tidak bisa dihapus permanen. Gunakan Nonaktifkan.',
  CONFLICT: 'Data bentrok dengan data yang sudah tersimpan.',
  INTERNAL_SERVER_ERROR: 'Terjadi gangguan pada server. Silakan coba beberapa saat lagi.',
})

export function mapApiErrorMessage(error, fallback = 'Terjadi kesalahan. Silakan coba lagi.') {
  if (!error) return fallback

  if (isApiError(error)) {
    if (error.isTimeout) return CODE_MESSAGES.TIMEOUT
    if (error.isNetworkError) return CODE_MESSAGES.NETWORK_ERROR

    // Prefer detailed validation messages when available
    if (error.code === 'VALIDATION_ERROR' && Array.isArray(error.details) && error.details.length) {
      const first = error.details[0]
      if (first?.constraints?.length) {
        return `${first.field ? `${first.field}: ` : ''}${first.constraints[0]}`
      }
    }

    // Prefer specific backend message for domain conflicts / policy errors
    if (
      error.message &&
      [
        'INSUFFICIENT_STOCK',
        'RETURN_POLICY_VIOLATION',
        'OVERPAYMENT_NOT_ALLOWED',
        'INVALID_ORDER_TRANSITION',
        'DEVICE_LIMIT_REACHED',
        'CONFLICT',
        'PRODUCT_IN_USE',
        'OWNER_PIN_NOT_SET',
        'INVALID_OWNER_PIN',
      ].includes(error.code)
    ) {
      return error.message
    }

    if (error.code && CODE_MESSAGES[error.code]) {
      return CODE_MESSAGES[error.code]
    }
    return error.message || fallback
  }

  return error.message || fallback
}

export function extractFieldErrors(error) {
  const map = {}
  if (!isApiError(error) || !Array.isArray(error.details)) return map
  for (const item of error.details) {
    if (item && typeof item.field === 'string' && Array.isArray(item.constraints) && item.constraints[0]) {
      map[item.field] = item.constraints[0]
    }
  }
  return map
}
