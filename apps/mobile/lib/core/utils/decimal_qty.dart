/// Representasi presisi tetap skala 3 desimal (`NUMERIC(14,3)`) berbasis integer
/// (`milliUnits`, di mana 1000 == 1.000) untuk mencegah galat floating-point
/// pada kuantitas, konversi satuan, dan perhitungan subtotal Rupiah.
class DecimalQty implements Comparable<DecimalQty> {
  const DecimalQty.fromMilli(this.milliUnits);

  static const int scale = 1000;
  static const DecimalQty zero = DecimalQty.fromMilli(0);
  static const DecimalQty one = DecimalQty.fromMilli(1000);

  final int milliUnits;

  bool get isPositive => milliUnits > 0;
  bool get isWhole => milliUnits % scale == 0;
  int get wholePart => milliUnits ~/ scale;

  /// Parse string angka seperti `"2"`, `"1.5"`, `"0.250"`, atau `"1,25"`.
  /// Mengembalikan `null` jika format tidak valid atau lebih dari 3 desimal.
  static DecimalQty? tryParse(String raw) {
    final normalized = raw.trim().replaceAll(',', '.');
    if (normalized.isEmpty) return null;
    final match = RegExp(r'^(\d+)(?:\.(\d{1,3}))?$').firstMatch(normalized);
    if (match == null) return null;

    final intPart = int.tryParse(match.group(1)!);
    if (intPart == null) return null;

    final fracRaw = match.group(2) ?? '';
    final fracPadded = fracRaw.padRight(3, '0');
    final fracPart = int.parse(fracPadded);

    return DecimalQty.fromMilli(intPart * scale + fracPart);
  }

  static DecimalQty parseOrZero(String? raw) {
    if (raw == null) return zero;
    return tryParse(raw) ?? zero;
  }

  /// Format baku backend (`NUMERIC(14,3)`), mis. `"1.500"`.
  String toApiString() {
    final absVal = milliUnits.abs();
    final sign = milliUnits < 0 ? '-' : '';
    final whole = absVal ~/ scale;
    final frac = (absVal % scale).toString().padLeft(3, '0');
    return '$sign$whole.$frac';
  }

  /// Format ringkas untuk UI Indonesia, mis. `"2"` atau `"1,5"` atau `"0,25"`.
  String toDisplayString() {
    final absVal = milliUnits.abs();
    final sign = milliUnits < 0 ? '-' : '';
    final whole = absVal ~/ scale;
    final frac = absVal % scale;
    if (frac == 0) return '$sign$whole';
    final fracStr = frac.toString().padLeft(3, '0').replaceFirst(RegExp(r'0+$'), '');
    return '$sign$whole,$fracStr';
  }

  DecimalQty operator +(DecimalQty other) => DecimalQty.fromMilli(milliUnits + other.milliUnits);
  DecimalQty operator -(DecimalQty other) => DecimalQty.fromMilli(milliUnits - other.milliUnits);

  /// Perkalian dua skala-3 menghasilkan skala-3 (pembulatan half-up).
  DecimalQty multiplyBy(DecimalQty other) {
    final product = BigInt.from(milliUnits) * BigInt.from(other.milliUnits);
    final rounded = (product + BigInt.from(500)) ~/ BigInt.from(1000);
    return DecimalQty.fromMilli(rounded.toInt());
  }

  /// Hitung subtotal baris dalam integer Rupiah (pembulatan half-up, selaras backend).
  int computeSubtotalIdr(int unitPriceIdr) {
    if (unitPriceIdr <= 0 || milliUnits <= 0) return 0;
    final raw = BigInt.from(unitPriceIdr) * BigInt.from(milliUnits);
    return ((raw + BigInt.from(500)) ~/ BigInt.from(1000)).toInt();
  }

  /// Hitung persentase diskon tampilan (2 angka desimal) secara integer-safe.
  static double computeDiscountPercent(int defaultPrice, int finalPrice) {
    if (defaultPrice <= 0 || finalPrice >= defaultPrice) return 0;
    final diff = defaultPrice - finalPrice;
    final scaledBasisPoints = (BigInt.from(diff) * BigInt.from(10000)) ~/ BigInt.from(defaultPrice);
    return scaledBasisPoints.toInt() / 100.0;
  }

  @override
  int compareTo(DecimalQty other) => milliUnits.compareTo(other.milliUnits);

  @override
  bool operator ==(Object other) => other is DecimalQty && other.milliUnits == milliUnits;

  @override
  int get hashCode => milliUnits.hashCode;

  @override
  String toString() => toApiString();
}

