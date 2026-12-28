import 'package:intl/intl.dart';

/// Utilitas format Rupiah (integer IDR tanpa desimal) dan waktu Asia/Makassar (WITA, UTC+8).
class PosFormatters {
  static const String storeTimezone = 'Asia/Makassar';
  static const Duration _witaOffset = Duration(hours: 8);

  static final NumberFormat _rupiahNumber = NumberFormat('#,##0', 'id_ID');

  static const List<String> _monthsShort = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Mei',
    'Jun',
    'Jul',
    'Agu',
    'Sep',
    'Okt',
    'Nov',
    'Des',
  ];

  /// Format integer Rupiah: `70000` -> `"Rp70.000"`, `-5000` -> `"-Rp5.000"`.
  static String rupiah(int amount) {
    final sign = amount < 0 ? '-' : '';
    final formatted = _rupiahNumber.format(amount.abs()).replaceAll(',', '.');
    return '${sign}Rp$formatted';
  }

  /// Konversi DateTime/ISO-8601 ke zona waktu tetap Asia/Makassar (UTC+08:00),
  /// deterministik di semua perangkat tanpa bergantung timezone OS.
  static String witaDateTime(dynamic input, {bool withZone = true}) {
    final dt = _parseDateTime(input);
    if (dt == null) return '—';
    final wita = dt.toUtc().add(_witaOffset);
    final dd = wita.day.toString().padLeft(2, '0');
    final mmm = _monthsShort[wita.month - 1];
    final yyyy = wita.year.toString();
    final hh = wita.hour.toString().padLeft(2, '0');
    final mm = wita.minute.toString().padLeft(2, '0');
    return withZone ? '$dd $mmm $yyyy, $hh:$mm WITA' : '$dd $mmm $yyyy, $hh:$mm';
  }

  static String witaDate(dynamic input) {
    final dt = _parseDateTime(input);
    if (dt == null) return '—';
    final wita = dt.toUtc().add(_witaOffset);
    final dd = wita.day.toString().padLeft(2, '0');
    final mmm = _monthsShort[wita.month - 1];
    return '$dd $mmm ${wita.year}';
  }

  static String paymentMethodLabel(String method) {
    return switch (method) {
      'CASH' => 'Tunai',
      'BANK_TRANSFER' => 'Transfer Bank',
      'QRIS_MANUAL' => 'QRIS Manual',
      _ => method,
    };
  }

  static String saleStatusLabel(String status) {
    return switch (status) {
      'COMPLETED' => 'Selesai',
      'PARTIALLY_RETURNED' => 'Retur Sebagian',
      'FULLY_RETURNED' => 'Retur Penuh',
      'REVERSED' => 'Dibatalkan (Reversal)',
      _ => status,
    };
  }

  static DateTime? _parseDateTime(dynamic input) {
    if (input == null) return null;
    if (input is DateTime) return input;
    if (input is String && input.trim().isNotEmpty) {
      return DateTime.tryParse(input.trim());
    }
    return null;
  }
}

