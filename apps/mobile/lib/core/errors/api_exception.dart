/// Exception terstandar untuk seluruh respons error REST API Cahaya Maspul.
class ApiException implements Exception {
  const ApiException({
    required this.statusCode,
    required this.code,
    required this.message,
    this.details,
    this.requestId,
    this.isNetworkError = false,
    this.isTimeout = false,
  });

  final int statusCode;
  final String code;
  final String message;
  final List<dynamic>? details;
  final String? requestId;
  final bool isNetworkError;
  final bool isTimeout;

  bool get isDeviceRevoked => code == 'DEVICE_REVOKED';
  bool get isDeviceNotActive => code == 'DEVICE_NOT_ACTIVE';
  bool get isUnauthorized => statusCode == 401;
  bool get isIdempotencyInProgress => code == 'IDEMPOTENCY_IN_PROGRESS';

  String get userMessage {
    if (isTimeout) {
      return 'Permintaan ke server melebihi batas waktu. Periksa koneksi lalu coba lagi.';
    }
    if (isNetworkError) {
      return 'Tidak dapat terhubung ke server. Periksa koneksi internet perangkat.';
    }

    switch (code) {
      case 'DEVICE_REVOKED':
        return 'Perangkat POS ini telah dicabut aksesnya oleh Owner.';
      case 'DEVICE_NOT_ACTIVE':
        return 'Perangkat belum aktif. Menunggu persetujuan Owner melalui website admin.';
      case 'UNAUTHORIZED':
      case 'TOKEN_EXPIRED':
        return 'Sesi login telah berakhir. Silakan masuk kembali.';
      case 'FORBIDDEN_ROLE':
        return 'Akun Anda tidak memiliki izin untuk tindakan ini.';
      case 'OWNER_PIN_NOT_SET':
        return 'PIN persetujuan Owner belum diatur. Minta Owner mengatur PIN 6 digit di website admin.';
      case 'INVALID_OWNER_PIN':
        return 'PIN Owner salah. Silakan coba lagi.';
      case 'OVERRIDE_APPROVAL_REQUIRED':
        return 'Harga khusus memerlukan persetujuan PIN Owner yang masih berlaku.';
      case 'INSUFFICIENT_STOCK':
        return message.isNotEmpty
            ? message
            : 'Stok tersedia di server tidak mencukupi untuk transaksi ini.';
      case 'PRICE_CHANGED':
        return message.isNotEmpty
            ? message
            : 'Harga produk telah berubah di server. Validasi ulang keranjang sebelum checkout.';
      case 'IDEMPOTENCY_IN_PROGRESS':
        return 'Transaksi yang sama sedang diproses server. Tunggu sebentar lalu coba kirim ulang.';
      case 'IDEMPOTENCY_KEY_CONFLICT':
        return 'Kunci transaksi bentrok dengan payload berbeda. Muat ulang keranjang.';
      case 'RATE_LIMITED':
        return 'Terlalu banyak percobaan dalam waktu singkat. Coba lagi beberapa saat lagi.';
      case 'VALIDATION_ERROR':
        if (details != null && details!.isNotEmpty) {
          final first = details!.first;
          if (first is Map && first['constraints'] is List && (first['constraints'] as List).isNotEmpty) {
            return '${first['field'] ?? 'Input'}: ${(first['constraints'] as List).first}';
          }
        }
        return message.isNotEmpty ? message : 'Data yang dikirim belum valid.';
      default:
        return message.isNotEmpty ? message : 'Terjadi kesalahan pada server.';
    }
  }

  @override
  String toString() => 'ApiException($statusCode, $code, $message)';
}

