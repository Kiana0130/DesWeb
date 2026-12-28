import 'dart:convert';
import 'dart:typed_data';

import '../../../core/utils/formatters.dart';
import '../../receipt/domain/receipt_models.dart';
import 'printer_models.dart';

/// Satu renderer ESC/POS & preview struk untuk seluruh printer Cahaya Maspul
/// (AccessGO Bluetooth & EPPOS Wired) pada lebar kertas 58 mm (32 kolom) maupun
/// 80 mm (48 kolom).
///
/// Prinsip:
/// - Satu model [DigitalReceipt], satu renderer dengan keluaran byte sesuai [PrinterProfile].
/// - Tidak pernah mencetak informasi toko (alamat/telepon/header/footer) yang null/kosong.
/// - Sanitasi karakter Unicode/Indonesia ke CP437/ASCII aman agar tidak tercetak karakter acak.
/// - Word-wrap rapi mengikuti `charsPerLine` sehingga teks tidak terpotong.
class EscPosReceiptRenderer {
  const EscPosReceiptRenderer();

  // Perintah standar ESC/POS
  static const List<int> _cmdInit = [0x1B, 0x40]; // ESC @
  static const List<int> _cmdAlignLeft = [0x1B, 0x61, 0x00]; // ESC a 0
  static const List<int> _cmdAlignCenter = [0x1B, 0x61, 0x01]; // ESC a 1
  static const List<int> _cmdBoldOn = [0x1B, 0x45, 0x01]; // ESC E 1
  static const List<int> _cmdBoldOff = [0x1B, 0x45, 0x00]; // ESC E 0
  static const List<int> _cmdSizeNormal = [0x1D, 0x21, 0x00]; // GS ! 0
  static const List<int> _cmdSizeDoubleHeight = [0x1D, 0x21, 0x01]; // GS ! 1
  static const List<int> _cmdPartialCut = [0x1D, 0x56, 0x42, 0x00]; // GS V 66 0

  /// Menghasilkan baris teks persis seperti lebar kolom printer untuk preview sebelum cetak.
  List<String> renderPreviewLines({
    required DigitalReceipt receipt,
    required PrinterProfile profile,
    String? cashierName,
    bool isReprint = false,
  }) {
    final cols = profile.charsPerLine;
    final sep = '-' * cols;
    final doubleSep = '=' * cols;
    final lines = <String>[];

    // Header toko (hanya cetak field yang benar-benar tersedia dari backend!)
    lines.addAll(_wrapText(sanitizeForEscPos(receipt.store.storeName.toUpperCase()), cols));
    if (_hasText(receipt.store.address)) {
      lines.addAll(_wrapText(sanitizeForEscPos(receipt.store.address!), cols));
    }
    if (_hasText(receipt.store.phone)) {
      lines.addAll(_wrapText(sanitizeForEscPos('Telp: ${receipt.store.phone!}'), cols));
    }
    if (_hasText(receipt.store.receiptHeader)) {
      lines.addAll(_wrapText(sanitizeForEscPos(receipt.store.receiptHeader!), cols));
    }

    if (isReprint) {
      lines.add('*** CETAK ULANG STRUK ***');
    }

    lines.add(doubleSep);
    lines.add(_keyValueLine('No. Struk', receipt.sale.receiptNumber, cols));
    lines.add(_keyValueLine('Waktu', PosFormatters.witaDateTime(receipt.sale.completedAt), cols));
    if (_hasText(cashierName)) {
      lines.add(_keyValueLine('Kasir', cashierName!, cols));
    }
    lines.add(sep);

    // Daftar barang
    for (final item in receipt.items) {
      final title = sanitizeForEscPos('${item.productNameSnapshot} (${item.unitNameSnapshot})');
      lines.addAll(_wrapText(title, cols));

      final qtyPrice =
          '${item.qty.toDisplayString()} x ${PosFormatters.rupiah(item.finalUnitPrice)}';
      final subtotalStr = PosFormatters.rupiah(item.lineSubtotal);
      lines.add(_twoColumnLine('  $qtyPrice', subtotalStr, cols));

      if (item.isPriceOverridden && item.defaultUnitPrice != item.finalUnitPrice) {
        lines.addAll(
          _wrapText(
            '  (Harga baku ${PosFormatters.rupiah(item.defaultUnitPrice)})',
            cols,
          ),
        );
      }
    }

    lines.add(sep);
    if (receipt.sale.discountOverrideTotal > 0) {
      lines.add(
        _twoColumnLine('Subtotal', PosFormatters.rupiah(receipt.sale.subtotalAmount), cols),
      );
      lines.add(
        _twoColumnLine(
          'Potongan',
          '-${PosFormatters.rupiah(receipt.sale.discountOverrideTotal)}',
          cols,
        ),
      );
    }
    lines.add(_twoColumnLine('TOTAL', PosFormatters.rupiah(receipt.sale.totalAmount), cols));
    lines.add(sep);

    // Pembayaran
    for (final pay in receipt.payments) {
      final prefix = pay.direction == 'OUT' ? 'Refund ' : '';
      final label = '$prefix${PosFormatters.paymentMethodLabel(pay.method)}';
      lines.add(_twoColumnLine(label, PosFormatters.rupiah(pay.amount), cols));

      if (pay.tenderedAmount != null) {
        lines.add(
          _twoColumnLine('  Uang Diterima', PosFormatters.rupiah(pay.tenderedAmount!), cols),
        );
      }
      if (pay.changeAmount != null && pay.changeAmount! > 0) {
        lines.add(_twoColumnLine('  Kembalian', PosFormatters.rupiah(pay.changeAmount!), cols));
      }
    }

    lines.add(doubleSep);
    if (_hasText(receipt.store.receiptFooter)) {
      lines.addAll(_wrapText(sanitizeForEscPos(receipt.store.receiptFooter!), cols));
    }

    return lines;
  }

  /// Menghasilkan payload byte ESC/POS lengkap untuk dikirim ke driver Bluetooth / USB.
  Uint8List renderReceiptBytes({
    required DigitalReceipt receipt,
    required PrinterProfile profile,
    String? cashierName,
    bool isReprint = false,
  }) {
    final cols = profile.charsPerLine;
    final sep = '-' * cols;
    final doubleSep = '=' * cols;
    final buf = BytesBuilder(copy: false);

    buf.add(_cmdInit);
    _appendDensityIfSupported(buf, profile);

    // Header Toko (tengah)
    buf.add(_cmdAlignCenter);
    if (profile.capabilities.supportsBold) buf.add(_cmdBoldOn);
    if (profile.capabilities.supportsDoubleSize) buf.add(_cmdSizeDoubleHeight);
    for (final line in _wrapText(sanitizeForEscPos(receipt.store.storeName.toUpperCase()), cols)) {
      _writeLine(buf, line);
    }
    if (profile.capabilities.supportsDoubleSize) buf.add(_cmdSizeNormal);
    if (profile.capabilities.supportsBold) buf.add(_cmdBoldOff);

    if (_hasText(receipt.store.address)) {
      for (final line in _wrapText(sanitizeForEscPos(receipt.store.address!), cols)) {
        _writeLine(buf, line);
      }
    }
    if (_hasText(receipt.store.phone)) {
      for (final line in _wrapText(sanitizeForEscPos('Telp: ${receipt.store.phone!}'), cols)) {
        _writeLine(buf, line);
      }
    }
    if (_hasText(receipt.store.receiptHeader)) {
      for (final line in _wrapText(sanitizeForEscPos(receipt.store.receiptHeader!), cols)) {
        _writeLine(buf, line);
      }
    }
    if (isReprint) {
      if (profile.capabilities.supportsBold) buf.add(_cmdBoldOn);
      _writeLine(buf, '*** CETAK ULANG STRUK ***');
      if (profile.capabilities.supportsBold) buf.add(_cmdBoldOff);
    }

    // Metadata transaksi (rata kiri)
    buf.add(_cmdAlignLeft);
    _writeLine(buf, doubleSep);
    _writeLine(buf, _keyValueLine('No. Struk', receipt.sale.receiptNumber, cols));
    _writeLine(buf, _keyValueLine('Waktu', PosFormatters.witaDateTime(receipt.sale.completedAt), cols));
    if (_hasText(cashierName)) {
      _writeLine(buf, _keyValueLine('Kasir', cashierName!, cols));
    }
    _writeLine(buf, sep);

    // Item belanja
    for (final item in receipt.items) {
      final title = sanitizeForEscPos('${item.productNameSnapshot} (${item.unitNameSnapshot})');
      for (final l in _wrapText(title, cols)) {
        _writeLine(buf, l);
      }
      final qtyPrice =
          '${item.qty.toDisplayString()} x ${PosFormatters.rupiah(item.finalUnitPrice)}';
      _writeLine(buf, _twoColumnLine('  $qtyPrice', PosFormatters.rupiah(item.lineSubtotal), cols));

      if (item.isPriceOverridden && item.defaultUnitPrice != item.finalUnitPrice) {
        for (final l in _wrapText(
          '  (Harga baku ${PosFormatters.rupiah(item.defaultUnitPrice)})',
          cols,
        )) {
          _writeLine(buf, l);
        }
      }
    }

    _writeLine(buf, sep);
    if (receipt.sale.discountOverrideTotal > 0) {
      _writeLine(
        buf,
        _twoColumnLine('Subtotal', PosFormatters.rupiah(receipt.sale.subtotalAmount), cols),
      );
      _writeLine(
        buf,
        _twoColumnLine(
          'Potongan',
          '-${PosFormatters.rupiah(receipt.sale.discountOverrideTotal)}',
          cols,
        ),
      );
    }

    if (profile.capabilities.supportsBold) buf.add(_cmdBoldOn);
    _writeLine(buf, _twoColumnLine('TOTAL', PosFormatters.rupiah(receipt.sale.totalAmount), cols));
    if (profile.capabilities.supportsBold) buf.add(_cmdBoldOff);
    _writeLine(buf, sep);

    // Pembayaran
    for (final pay in receipt.payments) {
      final prefix = pay.direction == 'OUT' ? 'Refund ' : '';
      final label = '$prefix${PosFormatters.paymentMethodLabel(pay.method)}';
      _writeLine(buf, _twoColumnLine(label, PosFormatters.rupiah(pay.amount), cols));

      if (pay.tenderedAmount != null) {
        _writeLine(
          buf,
          _twoColumnLine('  Uang Diterima', PosFormatters.rupiah(pay.tenderedAmount!), cols),
        );
      }
      if (pay.changeAmount != null && pay.changeAmount! > 0) {
        _writeLine(
          buf,
          _twoColumnLine('  Kembalian', PosFormatters.rupiah(pay.changeAmount!), cols),
        );
      }
    }

    _writeLine(buf, doubleSep);

    if (_hasText(receipt.store.receiptFooter)) {
      buf.add(_cmdAlignCenter);
      for (final l in _wrapText(sanitizeForEscPos(receipt.store.receiptFooter!), cols)) {
        _writeLine(buf, l);
      }
    }

    buf.add(_cmdAlignLeft);
    final feed = profile.feedLines.clamp(1, 10);
    buf.add([0x1B, 0x64, feed]); // ESC d n

    if (profile.capabilities.supportsCut) {
      buf.add(_cmdPartialCut);
    }

    return buf.takeBytes();
  }

  /// Menghasilkan payload ESC/POS untuk uji cetak (test receipt) di Pengaturan Printer.
  Uint8List renderTestReceiptBytes({
    required PrinterProfile profile,
    String storeName = 'Cahaya Maspul',
    DateTime? printedAt,
  }) {
    final cols = profile.charsPerLine;
    final sep = '-' * cols;
    final buf = BytesBuilder(copy: false);
    final now = printedAt ?? DateTime.now().toUtc();

    buf.add(_cmdInit);
    _appendDensityIfSupported(buf, profile);
    buf.add(_cmdAlignCenter);
    if (profile.capabilities.supportsBold) buf.add(_cmdBoldOn);
    _writeLine(buf, sanitizeForEscPos(storeName.toUpperCase()));
    _writeLine(buf, 'UJI CETAK PRINTER POS');
    if (profile.capabilities.supportsBold) buf.add(_cmdBoldOff);

    buf.add(_cmdAlignLeft);
    _writeLine(buf, sep);
    _writeLine(buf, _keyValueLine('Printer', profile.name, cols));
    _writeLine(buf, _keyValueLine('Koneksi', profile.connectionType.label, cols));
    _writeLine(buf, _keyValueLine('Kertas', '${profile.paperWidth.millimeters} mm ($cols kol)', cols));
    _writeLine(buf, _keyValueLine('Waktu', PosFormatters.witaDateTime(now), cols));
    _writeLine(buf, sep);
    _writeLine(buf, _twoColumnLine('Tes Rupiah', PosFormatters.rupiah(125000), cols));
    _writeLine(buf, '1234567890' * (cols ~/ 10) + '1234567890'.substring(0, cols % 10));
    _writeLine(buf, sep);
    buf.add(_cmdAlignCenter);
    _writeLine(buf, 'Printer siap digunakan.');
    buf.add(_cmdAlignLeft);
    buf.add([0x1B, 0x64, profile.feedLines.clamp(2, 10)]);
    if (profile.capabilities.supportsCut) {
      buf.add(_cmdPartialCut);
    }

    return buf.takeBytes();
  }

  /// Sanitasi karakter Unicode / tipografi Indonesia ke ASCII aman untuk printer ESC/POS.
  static String sanitizeForEscPos(String input) {
    final replaced = input
        .replaceAll('\u2014', '-')
        .replaceAll('\u2013', '-')
        .replaceAll('\u00B7', '-')
        .replaceAll('\u2022', '*')
        .replaceAll('\u201C', '"')
        .replaceAll('\u201D', '"')
        .replaceAll('\u2018', "'")
        .replaceAll('\u2019', "'")
        .replaceAll('\u00A0', ' ')
        .replaceAll(RegExp(r'[áàâäãå]'), 'a')
        .replaceAll(RegExp(r'[ÁÀÂÄÃÅ]'), 'A')
        .replaceAll(RegExp(r'[éèêë]'), 'e')
        .replaceAll(RegExp(r'[ÉÈÊË]'), 'E')
        .replaceAll(RegExp(r'[íìîï]'), 'i')
        .replaceAll(RegExp(r'[ÍÌÎÏ]'), 'I')
        .replaceAll(RegExp(r'[óòôöõ]'), 'o')
        .replaceAll(RegExp(r'[ÓÒÔÖÕ]'), 'O')
        .replaceAll(RegExp(r'[úùûü]'), 'u')
        .replaceAll(RegExp(r'[ÚÙÛÜ]'), 'U');

    final out = StringBuffer();
    for (final unit in replaced.codeUnits) {
      if (unit >= 0x20 && unit <= 0x7E) {
        out.writeCharCode(unit);
      } else if (unit == 0x0A || unit == 0x0D) {
        out.write(' ');
      }
    }
    return out.toString().replaceAll(RegExp(r' {2,}'), ' ').trimRight();
  }

  static List<String> _wrapText(String text, int maxCols) {
    final cleaned = text.trim();
    if (cleaned.isEmpty) return const [];
    if (cleaned.length <= maxCols) return [cleaned];

    final lines = <String>[];
    final words = cleaned.split(RegExp(r'\s+'));
    var current = StringBuffer();

    for (final word in words) {
      if (word.length > maxCols) {
        if (current.isNotEmpty) {
          lines.add(current.toString());
          current = StringBuffer();
        }
        var offset = 0;
        while (offset < word.length) {
          final end = (offset + maxCols < word.length) ? offset + maxCols : word.length;
          lines.add(word.substring(offset, end));
          offset = end;
        }
        continue;
      }

      if (current.isEmpty) {
        current.write(word);
      } else if (current.length + 1 + word.length <= maxCols) {
        current
          ..write(' ')
          ..write(word);
      } else {
        lines.add(current.toString());
        current = StringBuffer(word);
      }
    }

    if (current.isNotEmpty) {
      lines.add(current.toString());
    }
    return lines;
  }

  static String _keyValueLine(String key, String rawValue, int cols) {
    final value = sanitizeForEscPos(rawValue);
    final prefix = '$key: ';
    if (prefix.length + value.length <= cols) {
      return '$prefix$value';
    }
    return _twoColumnLine(key, value, cols);
  }

  static String _twoColumnLine(String rawLeft, String rawRight, int cols) {
    final left = sanitizeForEscPos(rawLeft);
    final right = sanitizeForEscPos(rawRight);
    const minGap = 1;
    if (left.length + minGap + right.length <= cols) {
      final spaces = cols - left.length - right.length;
      return '$left${' ' * spaces}$right';
    }
    final allowedLeft = (cols - right.length - minGap).clamp(1, cols);
    final trimmedLeft = left.length > allowedLeft ? left.substring(0, allowedLeft) : left;
    final spaces = (cols - trimmedLeft.length - right.length).clamp(1, cols);
    return '$trimmedLeft${' ' * spaces}$right';
  }

  static void _appendDensityIfSupported(BytesBuilder buf, PrinterProfile profile) {
    if (!profile.capabilities.supportsDensityControl) return;
    final n = (0x50 + (profile.densityLevel.clamp(0, 3) * 0x10)).clamp(0x50, 0x80);
    buf.add([0x12, 0x23, n]);
  }

  static void _writeLine(BytesBuilder buf, String line) {
    buf.add(ascii.encode(line));
    buf.addByte(0x0A);
  }

  static bool _hasText(String? v) => v != null && v.trim().isNotEmpty;
}

