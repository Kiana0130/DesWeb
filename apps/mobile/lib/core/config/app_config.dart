enum AppEnvironment { development, staging, production }

/// Konfigurasi lingkungan aplikasi POS Android Cahaya Maspul.
///
/// Penting:
/// - OPEN-01 (hosting produksi) belum ditetapkan, sehingga alamat server produksi
///   TIDAK di-hardcode dan harus diberikan melalui `--dart-define=API_BASE_URL=https://...`.
/// - Pada Android Emulator, `localhost` menunjuk ke emulator itu sendiri, bukan host
///   komputer development; default development menggunakan `http://10.0.2.2:3000/api/v1`.
/// - Pada HP Android fisik di jaringan LAN yang sama, kasir/developer dapat mengisi
///   alamat LAN (mis. `http://192.168.1.10:3000/api/v1`) via `--dart-define=API_BASE_URL=...`
///   atau pengaturan server di layar Login (hanya aktif di mode non-production).
class AppConfig {
  const AppConfig({
    required this.environment,
    required this.apiBaseUrl,
    this.requestTimeout = const Duration(seconds: 20),
  });

  static const String _rawEnv = String.fromEnvironment(
    'APP_ENV',
    defaultValue: 'development',
  );
  static const String _rawBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: '',
  );

  /// Default aman untuk Android Emulator -> host machine port 3000.
  static const String emulatorDefaultApiUrl = 'http://10.0.2.2:3000/api/v1';

  final AppEnvironment environment;
  final String apiBaseUrl;
  final Duration requestTimeout;

  bool get isProduction => environment == AppEnvironment.production;
  bool get allowRuntimeBaseUrlOverride => !isProduction;

  static AppConfig fromEnvironment({String? overrideBaseUrl}) {
    final env = switch (_rawEnv.trim().toLowerCase()) {
      'production' || 'prod' => AppEnvironment.production,
      'staging' || 'stage' => AppEnvironment.staging,
      _ => AppEnvironment.development,
    };

    final configured = (overrideBaseUrl != null && overrideBaseUrl.trim().isNotEmpty)
        ? overrideBaseUrl.trim()
        : (_rawBaseUrl.trim().isNotEmpty ? _rawBaseUrl.trim() : emulatorDefaultApiUrl);

    final normalized = normalizeBaseUrl(configured, requireHttps: env == AppEnvironment.production);

    return AppConfig(environment: env, apiBaseUrl: normalized);
  }

  static String normalizeBaseUrl(String raw, {bool requireHttps = false}) {
    final trimmed = raw.trim().replaceAll(RegExp(r'/+$'), '');
    final uri = Uri.tryParse(trimmed);
    if (uri == null || !uri.hasScheme || uri.host.isEmpty) {
      throw ArgumentError('API_BASE_URL tidak valid: "$raw"');
    }
    if (requireHttps && uri.scheme.toLowerCase() != 'https') {
      throw ArgumentError('Mode production wajib menggunakan HTTPS: "$raw"');
    }
    if (uri.scheme != 'http' && uri.scheme != 'https') {
      throw ArgumentError('Skema URL harus http atau https: "$raw"');
    }
    return trimmed;
  }
}

