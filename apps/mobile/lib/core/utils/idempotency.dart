import 'dart:convert';
import 'package:uuid/uuid.dart';

class IdempotencyHelper {
  static const Uuid _uuid = Uuid();
  static final RegExp _uuidV4Regex = RegExp(
    r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
    caseSensitive: false,
  );

  static String generateUuidV4() => _uuid.v4();

  static bool isValidUuidV4(String? value) {
    if (value == null) return false;
    return _uuidV4Regex.hasMatch(value.trim());
  }

  /// Menghasilkan JSON deterministik agar perbandingan payload retry akurat.
  static String canonicalJson(Object? value) {
    return jsonEncode(_sortRecursive(value));
  }

  static Object? _sortRecursive(Object? value) {
    if (value is Map) {
      final sorted = <String, Object?>{};
      final keys = value.keys.map((e) => e.toString()).toList()..sort();
      for (final key in keys) {
        sorted[key] = _sortRecursive(value[key]);
      }
      return sorted;
    }
    if (value is List) {
      return value.map(_sortRecursive).toList();
    }
    return value;
  }
}

