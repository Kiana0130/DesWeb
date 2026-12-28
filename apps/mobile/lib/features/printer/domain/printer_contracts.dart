import 'dart:typed_data';

import 'printer_models.dart';

/// Kontrak koneksi aktif ke satu unit printer thermal (Bluetooth SPP atau USB Host).
///
/// Aturan keselamatan:
/// - Driver TIDAK BOLEH berpura-pura sukses jika hardware tidak merespons.
/// - Jika kegagalan terjadi SETELAH pengiriman byte dimulai, lempar [PrinterException]
///   dengan `isUncertainOutcome: true` agar job dicatat `UNKNOWN` (bukan auto-retry).
abstract class PrinterConnection {
  PrinterProfile get profile;
  PrinterConnectionStatus get status;

  Future<void> connect({Duration timeout = const Duration(seconds: 10)});
  Future<void> disconnect();
  Future<PrinterHardwareStatus> queryStatus();
  Future<int> writeBytes(Uint8List bytes, {Duration timeout = const Duration(seconds: 12)});
}

/// Kontrak driver printer modular per jenis koneksi (Bluetooth / USB Wired).
abstract class PrinterDriver {
  PrinterConnectionType get connectionType;

  Future<bool> requestPermissions();
  Future<List<PrinterDevice>> discoverDevices();
  Future<PrinterConnection> openConnection(PrinterProfile profile);
}
