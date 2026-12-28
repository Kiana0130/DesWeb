import 'dart:async';
import 'package:flutter/foundation.dart';

import '../../../core/errors/api_exception.dart';
import '../../../core/network/pos_api_client.dart';
import '../../../core/storage/secure_storage_service.dart';
import '../../device/data/device_identity_service.dart';
import '../data/auth_repository.dart';
import '../domain/auth_models.dart';

enum AuthFlowState {
  initializing,
  unauthenticated,
  pendingApproval,
  active,
  revoked,
}

/// Mengelola siklus autentikasi POS Android:
/// - Restore sesi dari Android Keystore saat start aplikasi
/// - Login akun individual (`POST /auth/login` dengan `clientType: POS`)
/// - Status `POS_PENDING` dengan polling tidak agresif (15 detik) & tombol cek manual
/// - Deduped `POST /auth/session/upgrade` begitu Owner mengaktifkan perangkat
/// - Penanganan `403 DEVICE_REVOKED` (menghentikan akses tanpa membuat UUID baru!)
/// - Logout resmi ke backend + pembersihan token lokal
class AuthController extends ChangeNotifier {
  AuthController({
    required this._authRepository,
    required this._deviceIdentity,
    required this._secureStorage,
    required this._apiClient,
    this._pendingPollInterval = const Duration(seconds: 15),
  }) {
    _apiClient.onSessionExpired = _handleSessionExpired;
    _apiClient.onDeviceRevoked = _handleDeviceRevoked;
  }

  final AuthRepository _authRepository;
  final DeviceIdentityService _deviceIdentity;
  final SecureStoragePort _secureStorage;
  final PosApiClient _apiClient;
  final Duration _pendingPollInterval;

  AuthFlowState _state = AuthFlowState.initializing;
  AuthSession? _session;
  DeviceMetadata? _deviceMetadata;
  bool _busy = false;
  String? _errorMessage;
  String? _revokedNotice;

  Timer? _pendingPollTimer;
  Future<bool>? _upgradeInFlight;

  AuthFlowState get state => _state;
  AuthSession? get session => _session;
  DeviceMetadata? get deviceMetadata => _deviceMetadata;
  bool get isBusy => _busy;
  String? get errorMessage => _errorMessage;
  String? get revokedNotice => _revokedNotice;
  bool get isPosActive => _state == AuthFlowState.active && (_session?.isPosActive ?? false);

  Future<void> bootstrap() async {
    _state = AuthFlowState.initializing;
    _errorMessage = null;
    notifyListeners();

    _deviceMetadata = await _deviceIdentity.loadMetadata();
    final storedAccess = await _secureStorage.read(SecureStorageKeys.accessToken);
    final storedRefresh = await _secureStorage.read(SecureStorageKeys.refreshToken);

    if ((storedAccess == null || storedAccess.isEmpty) &&
        (storedRefresh == null || storedRefresh.isEmpty)) {
      _state = AuthFlowState.unauthenticated;
      notifyListeners();
      return;
    }

    try {
      final me = await _authRepository.fetchMe();
      await _applySession(me);
    } on ApiException catch (e) {
      if (e.isDeviceRevoked) {
        _handleDeviceRevoked(e.userMessage);
      } else if (e.isNetworkError || e.isTimeout) {
        // Offline saat restart: jika sebelumnya punya refresh token, izinkan masuk
        // ke mode offline terbatas (hanya draft & cache; checkout terkunci sampai online!).
        if (storedRefresh != null && storedRefresh.isNotEmpty) {
          _session = AuthSession(
            user: const AuthUser(
              id: '',
              username: 'kasir',
              fullName: 'Sesi Offline',
              role: 'CASHIER',
            ),
            tokenScope: 'POS_ACTIVE',
            device: PosDeviceInfo(
              id: '',
              deviceIdentifier: _deviceMetadata?.deviceIdentifier ?? '',
              name: _deviceMetadata?.deviceName ?? 'Perangkat POS',
              status: 'ACTIVE',
            ),
          );
          _state = AuthFlowState.active;
          notifyListeners();
        } else {
          _state = AuthFlowState.unauthenticated;
          notifyListeners();
        }
      } else {
        await _apiClient.clearSessionTokensOnly();
        _state = AuthFlowState.unauthenticated;
        notifyListeners();
      }
    } catch (_) {
      _state = AuthFlowState.unauthenticated;
      notifyListeners();
    }
  }

  Future<bool> login({
    required String username,
    required String password,
    String? customDeviceName,
  }) async {
    if (_busy) return false;
    _busy = true;
    _errorMessage = null;
    _revokedNotice = null;
    notifyListeners();

    try {
      _deviceMetadata ??= await _deviceIdentity.loadMetadata();
      final result = await _authRepository.loginPos(
        username: username,
        password: password,
        customDeviceName: customDeviceName,
      );
      await _applySession(result);
      return true;
    } on ApiException catch (e) {
      if (e.isDeviceRevoked) {
        _handleDeviceRevoked(e.userMessage);
      } else {
        _errorMessage = e.userMessage;
      }
      return false;
    } catch (e) {
      _errorMessage = 'Gagal masuk: $e';
      return false;
    } finally {
      _busy = false;
      notifyListeners();
    }
  }

  /// Cek status aktivasi perangkat saat `POS_PENDING`. Jika Owner sudah mengaktifkan
  /// (`device.status == ACTIVE`), otomatis memanggil `POST /auth/session/upgrade` sekali saja.
  Future<bool> checkEnrollmentAndUpgrade({bool silent = false}) async {
    if (_upgradeInFlight != null) return _upgradeInFlight!;
    if (_state != AuthFlowState.pendingApproval) return false;

    final future = _runCheckAndUpgrade(silent: silent);
    _upgradeInFlight = future;
    future.whenComplete(() {
      _upgradeInFlight = null;
    });
    return future;
  }

  Future<bool> _runCheckAndUpgrade({required bool silent}) async {
    if (!silent) {
      _busy = true;
      _errorMessage = null;
      notifyListeners();
    }

    try {
      final me = await _authRepository.fetchMe();
      _session = me;
      final deviceStatus = me.device?.status;

      if (deviceStatus == 'REVOKED') {
        _handleDeviceRevoked('Perangkat POS ini telah dicabut oleh Owner.');
        return false;
      }

      if (deviceStatus == 'ACTIVE') {
        if (me.isPosPending) {
          final upgraded = await _authRepository.upgradeSession();
          await _applySession(upgraded);
        } else {
          await _applySession(me);
        }
        return true;
      }

      if (!silent) {
        _errorMessage = null;
      }
      return false;
    } on ApiException catch (e) {
      if (e.isDeviceRevoked) {
        _handleDeviceRevoked(e.userMessage);
      } else if (!silent) {
        _errorMessage = e.userMessage;
      }
      return false;
    } finally {
      if (!silent) {
        _busy = false;
        notifyListeners();
      }
    }
  }

  Future<void> logout() async {
    _stopPendingPolling();
    _busy = true;
    notifyListeners();
    try {
      await _authRepository.logout();
    } catch (_) {
      await _apiClient.clearSessionTokensOnly();
    } finally {
      _session = null;
      _errorMessage = null;
      _state = AuthFlowState.unauthenticated;
      _busy = false;
      notifyListeners();
    }
  }

  void dismissRevokedToLogin() {
    _revokedNotice = null;
    _errorMessage = null;
    _state = AuthFlowState.unauthenticated;
    notifyListeners();
  }

  Future<void> _applySession(AuthSession newSession) async {
    _session = newSession;
    _errorMessage = null;

    if (newSession.device?.isRevoked == true) {
      _handleDeviceRevoked('Perangkat POS ini telah dicabut aksesnya oleh Owner.');
      return;
    }

    if (newSession.isPosPending) {
      if (newSession.device?.isActive == true) {
        // Sudah aktif di server -> langsung upgrade sesi
        final upgraded = await _authRepository.upgradeSession();
        _session = upgraded;
        _stopPendingPolling();
        _state = AuthFlowState.active;
      } else {
        _state = AuthFlowState.pendingApproval;
        _startPendingPolling();
      }
    } else if (newSession.isPosActive) {
      _stopPendingPolling();
      _state = AuthFlowState.active;
    } else {
      _stopPendingPolling();
      _state = AuthFlowState.unauthenticated;
    }
    notifyListeners();
  }

  void _startPendingPolling() {
    _stopPendingPolling();
    _pendingPollTimer = Timer.periodic(_pendingPollInterval, (_) {
      if (_state == AuthFlowState.pendingApproval) {
        checkEnrollmentAndUpgrade(silent: true);
      } else {
        _stopPendingPolling();
      }
    });
  }

  void _stopPendingPolling() {
    _pendingPollTimer?.cancel();
    _pendingPollTimer = null;
  }

  void _handleSessionExpired() {
    _stopPendingPolling();
    _session = null;
    _errorMessage = 'Sesi berakhir. Silakan masuk kembali.';
    _state = AuthFlowState.unauthenticated;
    notifyListeners();
  }

  void _handleDeviceRevoked(String message) {
    _stopPendingPolling();
    _session = null;
    _revokedNotice = message;
    _errorMessage = message;
    _state = AuthFlowState.revoked;
    notifyListeners();
  }

  @override
  void dispose() {
    _stopPendingPolling();
    super.dispose();
  }
}
