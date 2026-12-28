import 'package:shared_preferences/shared_preferences.dart';

/// Penyimpanan preferensi non-rahasia (waktu sync terakhir, kebijakan diskon cache,
/// dan override alamat server development). Tidak menyimpan token, password, atau PIN.
class AppPreferences {
  AppPreferences(this._prefs);

  static const String _keyLastSyncAt = 'cm_pos_last_sync_at';
  static const String _keyMaxDiscountPct = 'cm_pos_max_discount_pct';
  static const String _keyDevApiBaseUrl = 'cm_pos_dev_api_base_url';

  final SharedPreferences _prefs;

  String? get lastSyncAt => _prefs.getString(_keyLastSyncAt);
  Future<void> setLastSyncAt(String? iso) async {
    if (iso == null || iso.isEmpty) {
      await _prefs.remove(_keyLastSyncAt);
    } else {
      await _prefs.setString(_keyLastSyncAt, iso);
    }
  }

  String get maxCashierDiscountPct => _prefs.getString(_keyMaxDiscountPct) ?? '5.00';
  Future<void> setMaxCashierDiscountPct(String value) =>
      _prefs.setString(_keyMaxDiscountPct, value);

  String? get devApiBaseUrl => _prefs.getString(_keyDevApiBaseUrl);
  Future<void> setDevApiBaseUrl(String? url) async {
    if (url == null || url.trim().isEmpty) {
      await _prefs.remove(_keyDevApiBaseUrl);
    } else {
      await _prefs.setString(_keyDevApiBaseUrl, url.trim());
    }
  }
}

