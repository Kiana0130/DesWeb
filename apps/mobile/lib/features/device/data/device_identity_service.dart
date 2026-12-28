import 'dart:io';

import 'package:device_info_plus/device_info_plus.dart';
import 'package:package_info_plus/package_info_plus.dart';

import '../../../core/storage/secure_storage_service.dart';
import '../../../core/utils/idempotency.dart';

class DeviceMetadata {
  const DeviceMetadata({
    required this.deviceIdentifier,
    required this.deviceName,
    required this.osVersion,
    required this.appVersion,
  });

  final String deviceIdentifier;
  final String deviceName;
  final String osVersion;
  final String appVersion;
}

/// Mengelola identitas perangkat POS berbasis UUID v4 acak di Android Keystore.
///
/// Aturan keamanan (OPEN-05 & Business Rules v1.6):
/// - UUID v4 dibuat satu kali saat instalasi awal dan disimpan di `flutter_secure_storage`.
/// - UUID yang sama dipertahankan lintas restart/logout/update.
/// - DILARANG membaca IMEI, Android ID, serial number, MAC address, atau hardware ID.
/// - DILARANG meregenerasi UUID otomatis saat perangkat berstatus REVOKED.
class DeviceIdentityService {
  DeviceIdentityService({
    required this._secureStorage,
    this._deviceInfo,
  });

  final SecureStoragePort _secureStorage;
  final DeviceInfoPlugin? _deviceInfo;

  /// Mengambil UUID v4 tersimpan atau menghasilkan satu UUID v4 baru bila belum ada.
  Future<String> getOrCreateDeviceIdentifier() async {
    final existing = await _secureStorage.read(SecureStorageKeys.deviceIdentifier);
    if (existing != null && IdempotencyHelper.isValidUuidV4(existing)) {
      return existing;
    }
    final fresh = IdempotencyHelper.generateUuidV4();
    await _secureStorage.write(SecureStorageKeys.deviceIdentifier, fresh);
    return fresh;
  }

  Future<DeviceMetadata> loadMetadata() async {
    final uuid = await getOrCreateDeviceIdentifier();

    String deviceName = 'Perangkat POS Android';
    String osVersion = 'Android 10+';
    String appVersion = '1.0.0';

    try {
      if (Platform.isAndroid) {
        final info = await (_deviceInfo ?? DeviceInfoPlugin()).androidInfo;
        final brand = info.brand.trim();
        final model = info.model.trim();
        final combined = [brand, model].where((e) => e.isNotEmpty).join(' ');
        if (combined.isNotEmpty) {
          deviceName = combined.length > 120 ? combined.substring(0, 120) : combined;
        }
        osVersion = 'Android ${info.version.release} (API ${info.version.sdkInt})';
      }
    } catch (_) {
      // Gunakan fallback aman di environment non-Android / unit test
    }

    try {
      final pkg = await PackageInfo.fromPlatform();
      if (pkg.version.isNotEmpty) {
        appVersion = pkg.version;
      }
    } catch (_) {
      // Fallback aman di unit test
    }

    return DeviceMetadata(
      deviceIdentifier: uuid,
      deviceName: deviceName,
      osVersion: osVersion.length > 32 ? osVersion.substring(0, 32) : osVersion,
      appVersion: appVersion.length > 32 ? appVersion.substring(0, 32) : appVersion,
    );
  }
}
