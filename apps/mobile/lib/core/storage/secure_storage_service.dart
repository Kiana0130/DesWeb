import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Abstraksi penyimpanan aman berbasis Android Keystore (`flutter_secure_storage`).
///
/// Hanya menyimpan:
/// - `device_identifier` (UUID v4 acak buatan aplikasi, stabil lintas restart/update)
/// - `access_token` (JWT POS)
/// - `refresh_token` (opaque 256-bit POS_ACTIVE)
///
/// TIDAK PERNAH menyimpan password kasir atau PIN Owner!
abstract class SecureStoragePort {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class SecureStorageKeys {
  static const String deviceIdentifier = 'cm_pos_device_identifier_v1';
  static const String accessToken = 'cm_pos_access_token_v1';
  static const String refreshToken = 'cm_pos_refresh_token_v1';
}

class AndroidKeystoreStorage implements SecureStoragePort {
  AndroidKeystoreStorage({FlutterSecureStorage? storage})
    : _storage =
          storage ??
          const FlutterSecureStorage(
            aOptions: AndroidOptions(encryptedSharedPreferences: true),
          );

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) => _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

/// Implementasi in-memory untuk pengujian unit & integrasi Dart/Flutter.
class InMemorySecureStorage implements SecureStoragePort {
  final Map<String, String> _store = {};

  @override
  Future<String?> read(String key) async => _store[key];

  @override
  Future<void> write(String key, String value) async {
    _store[key] = value;
  }

  @override
  Future<void> delete(String key) async {
    _store.remove(key);
  }

  Map<String, String> snapshot() => Map.unmodifiable(_store);
}

