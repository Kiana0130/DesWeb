import 'package:flutter/foundation.dart';

import '../../../core/errors/api_exception.dart';
import '../../../core/network/connectivity_service.dart';
import '../../../core/storage/app_preferences.dart';
import '../data/catalog_sync_repository.dart';

class SyncController extends ChangeNotifier {
  SyncController({
    required this._syncRepository,
    required this._connectivity,
    this._preferences,
  });

  final CatalogSyncRepository _syncRepository;
  final ConnectivityService _connectivity;
  final AppPreferences? _preferences;

  bool _syncing = false;
  String? _lastSyncAt;
  String _maxCashierDiscountPct = '5.00';
  String? _errorMessage;
  CatalogSyncResult? _lastResult;

  bool get isSyncing => _syncing;
  String? get lastSyncAt => _lastSyncAt;
  String get maxCashierDiscountPct => _maxCashierDiscountPct;
  String? get errorMessage => _errorMessage;
  CatalogSyncResult? get lastResult => _lastResult;

  Future<void> initFromLocal() async {
    _lastSyncAt = await _syncRepository.getLastSyncCursor() ?? _preferences?.lastSyncAt;
    _maxCashierDiscountPct = await _syncRepository.getCachedMaxCashierDiscountPct();
    notifyListeners();
  }

  Future<bool> syncNow({bool forceFull = false}) async {
    if (_syncing) return false;
    if (_connectivity.isOffline) {
      _errorMessage = 'Perangkat sedang offline. Menampilkan cache katalog terakhir.';
      notifyListeners();
      return false;
    }

    _syncing = true;
    _errorMessage = null;
    notifyListeners();

    try {
      final result = await _syncRepository.syncCatalog(forceFull: forceFull);
      _lastResult = result;
      _lastSyncAt = result.serverTime;
      _maxCashierDiscountPct = result.maxCashierDiscountPct;
      await _preferences?.setLastSyncAt(result.serverTime);
      await _preferences?.setMaxCashierDiscountPct(result.maxCashierDiscountPct);
      return true;
    } on ApiException catch (e) {
      _errorMessage = e.userMessage;
      return false;
    } catch (e) {
      _errorMessage = 'Sinkronisasi katalog gagal: $e';
      return false;
    } finally {
      _syncing = false;
      notifyListeners();
    }
  }
}
