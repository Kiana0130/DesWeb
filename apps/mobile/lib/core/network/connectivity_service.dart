import 'dart:async';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/foundation.dart';

/// Memantau status koneksi jaringan (online/offline serta perpindahan Wi-Fi <-> Seluler).
class ConnectivityService extends ChangeNotifier {
  ConnectivityService({
    this._connectivity,
    bool initialOnline = true,
  }) : _isOnline = initialOnline;

  final Connectivity? _connectivity;
  StreamSubscription<List<ConnectivityResult>>? _subscription;
  bool _isOnline;

  bool get isOnline => _isOnline;
  bool get isOffline => !_isOnline;

  Future<void> init() async {
    final conn = _connectivity;
    if (conn == null) return;
    try {
      final results = await conn.checkConnectivity();
      _applyResults(results);
      _subscription?.cancel();
      _subscription = conn.onConnectivityChanged.listen(_applyResults);
    } catch (_) {
      // Abaikan jika plugin platform tidak tersedia di environment test
    }
  }

  void _applyResults(List<ConnectivityResult> results) {
    final online = results.any((r) => r != ConnectivityResult.none);
    if (online != _isOnline) {
      _isOnline = online;
      notifyListeners();
    }
  }

  /// Utilitas untuk pengujian unit/widget maupun pembaruan manual saat network error.
  void setOnlineForTest(bool value) {
    if (_isOnline != value) {
      _isOnline = value;
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _subscription?.cancel();
    super.dispose();
  }
}
