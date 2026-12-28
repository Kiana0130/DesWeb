import '../../../core/network/pos_api_client.dart';
import '../../../core/storage/secure_storage_service.dart';
import '../../device/data/device_identity_service.dart';
import '../domain/auth_models.dart';

class AuthRepository {
  AuthRepository({
    required this._apiClient,
    required this._secureStorage,
    required this._deviceIdentity,
  });

  final PosApiClient _apiClient;
  final SecureStoragePort _secureStorage;
  final DeviceIdentityService _deviceIdentity;

  Future<AuthSession> loginPos({
    required String username,
    required String password,
    String? customDeviceName,
  }) async {
    final meta = await _deviceIdentity.loadMetadata();
    final deviceName = (customDeviceName != null && customDeviceName.trim().isNotEmpty)
        ? customDeviceName.trim()
        : meta.deviceName;

    final res = await _apiClient.post(
      '/auth/login',
      body: {
        'username': username.trim().toLowerCase(),
        'password': password,
        'clientType': 'POS',
        'deviceIdentifier': meta.deviceIdentifier,
        'deviceName': deviceName,
        'osVersion': meta.osVersion,
        'appVersion': meta.appVersion,
      },
      includeAuth: false,
      includeDeviceId: false,
      allowRefresh: false,
    );

    final map = res.data as Map<String, dynamic>;
    final accessToken = map['accessToken']?.toString() ?? '';
    final refreshToken = map['refreshToken']?.toString();
    final tokenScope = map['tokenScope']?.toString() ?? 'POS_PENDING';

    await _secureStorage.write(SecureStorageKeys.accessToken, accessToken);
    if (refreshToken != null && refreshToken.isNotEmpty) {
      await _secureStorage.write(SecureStorageKeys.refreshToken, refreshToken);
    } else {
      await _secureStorage.delete(SecureStorageKeys.refreshToken);
    }

    return AuthSession(
      user: AuthUser.fromJson(map['user'] as Map<String, dynamic>),
      tokenScope: tokenScope,
      device: map['device'] is Map<String, dynamic>
          ? PosDeviceInfo.fromJson(map['device'] as Map<String, dynamic>)
          : null,
    );
  }

  Future<AuthSession> fetchMe() async {
    final res = await _apiClient.get('/auth/me', includeAuth: true, includeDeviceId: true);
    final map = res.data as Map<String, dynamic>;
    return AuthSession(
      user: AuthUser.fromJson(map['user'] as Map<String, dynamic>),
      tokenScope: map['tokenScope']?.toString() ?? 'POS_PENDING',
      device: map['device'] is Map<String, dynamic>
          ? PosDeviceInfo.fromJson(map['device'] as Map<String, dynamic>)
          : null,
    );
  }

  /// Upgrade token dari `POS_PENDING` -> `POS_ACTIVE` setelah Owner mengaktifkan perangkat.
  Future<AuthSession> upgradeSession() async {
    final res = await _apiClient.post(
      '/auth/session/upgrade',
      body: const {},
      includeAuth: true,
      includeDeviceId: true,
      allowRefresh: false,
    );
    final map = res.data as Map<String, dynamic>;
    final accessToken = map['accessToken']?.toString() ?? '';
    final refreshToken = map['refreshToken']?.toString() ?? '';

    await _secureStorage.write(SecureStorageKeys.accessToken, accessToken);
    if (refreshToken.isNotEmpty) {
      await _secureStorage.write(SecureStorageKeys.refreshToken, refreshToken);
    }

    return AuthSession(
      user: AuthUser.fromJson(map['user'] as Map<String, dynamic>),
      tokenScope: map['tokenScope']?.toString() ?? 'POS_ACTIVE',
      device: map['device'] is Map<String, dynamic>
          ? PosDeviceInfo.fromJson(map['device'] as Map<String, dynamic>)
          : null,
    );
  }

  Future<void> logout() async {
    final refreshToken = await _secureStorage.read(SecureStorageKeys.refreshToken);
    try {
      await _apiClient.post(
        '/auth/logout',
        body: refreshToken != null ? {'refreshToken': refreshToken} : const {},
        includeAuth: true,
        includeDeviceId: true,
        allowRefresh: false,
      );
    } finally {
      await _apiClient.clearSessionTokensOnly();
    }
  }
}
