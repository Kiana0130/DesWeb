import 'dart:async';

import 'package:flutter/services.dart';

import '../domain/printer_contracts.dart';
import '../domain/printer_models.dart';

/// Port transport tingkat rendah untuk Bluetooth Classic SPP Android (printer AccessGO).
/// Memisahkan channel Android native dari logika domain agar dapat diuji deterministik.
abstract class BluetoothPrinterTransport {
  Future<bool> requestPermissions();
  Future<List<PrinterDevice>> scanAndBondedDevices();
  Future<void> connect(String macAddress, {required int timeoutMs});
  Future<void> disconnect();
  Future<int> writeChunk(Uint8List bytes, {required int timeoutMs});
  Future<bool> isConnected();
}

class MethodChannelBluetoothTransport implements BluetoothPrinterTransport {
  const MethodChannelBluetoothTransport({
    MethodChannel? channel,
  }) : _channel = channel ?? const MethodChannel('com.cahayamaspul.pos/printer_bluetooth');

  final MethodChannel _channel;

  @override
  Future<bool> requestPermissions() async {
    try {
      final granted = await _channel.invokeMethod<bool>('requestPermissions');
      return granted == true;
    } on PlatformException catch (e) {
      throw _mapPlatformException(e);
    } on MissingPluginException {
      throw const PrinterException(
        failureCode: PrinterFailureCode.deviceNotFound,
        message: 'Driver Bluetooth native hanya tersedia di perangkat Android.',
      );
    }
  }

  @override
  Future<List<PrinterDevice>> scanAndBondedDevices() async {
    try {
      final rawList = await _channel.invokeMethod<List<Object?>>('listDevices') ?? const [];
      return rawList
          .whereType<Map<Object?, Object?>>()
          .map(
            (m) => PrinterDevice.fromPlatformMap(
              m,
              connectionType: PrinterConnectionType.bluetooth,
            ),
          )
          .where((d) => d.address.trim().isNotEmpty)
          .toList();
    } on PlatformException catch (e) {
      throw _mapPlatformException(e);
    } on MissingPluginException {
      throw const PrinterException(
        failureCode: PrinterFailureCode.deviceNotFound,
        message: 'Pemindaian Bluetooth hanya tersedia pada perangkat Android.',
      );
    }
  }

  @override
  Future<void> connect(String macAddress, {required int timeoutMs}) async {
    try {
      await _channel
          .invokeMethod<void>('connect', {'address': macAddress, 'timeoutMs': timeoutMs})
          .timeout(Duration(milliseconds: timeoutMs + 2000));
    } on TimeoutException {
      throw const PrinterException(
        failureCode: PrinterFailureCode.timeout,
        message: 'Koneksi Bluetooth melebihi batas waktu.',
      );
    } on PlatformException catch (e) {
      throw _mapPlatformException(e);
    } on MissingPluginException {
      throw const PrinterException(
        failureCode: PrinterFailureCode.deviceNotFound,
        message: 'Koneksi Bluetooth native hanya tersedia pada perangkat Android.',
      );
    }
  }

  @override
  Future<void> disconnect() async {
    try {
      await _channel.invokeMethod<void>('disconnect');
    } catch (_) {
      // Abaikan error saat menutup socket yang sudah putus
    }
  }

  @override
  Future<int> writeChunk(Uint8List bytes, {required int timeoutMs}) async {
    try {
      final written = await _channel
          .invokeMethod<int>('write', {'bytes': bytes, 'timeoutMs': timeoutMs})
          .timeout(Duration(milliseconds: timeoutMs + 2000));
      return written ?? 0;
    } on TimeoutException {
      throw const PrinterException(
        failureCode: PrinterFailureCode.timeout,
        message: 'Pengiriman data Bluetooth melebihi batas waktu.',
        isUncertainOutcome: true,
      );
    } on PlatformException catch (e) {
      throw _mapPlatformException(e, duringWrite: true);
    } on MissingPluginException {
      throw const PrinterException(
        failureCode: PrinterFailureCode.deviceNotFound,
        message: 'Pengiriman Bluetooth native hanya tersedia pada perangkat Android.',
      );
    }
  }

  @override
  Future<bool> isConnected() async {
    try {
      final connected = await _channel.invokeMethod<bool>('isConnected');
      return connected == true;
    } catch (_) {
      return false;
    }
  }

  static PrinterException _mapPlatformException(PlatformException e, {bool duringWrite = false}) {
    final code = PrinterFailureCode.fromCode(e.code);
    final uncertain = duringWrite &&
        (code == PrinterFailureCode.bluetoothDisconnected ||
            code == PrinterFailureCode.timeout ||
            code == PrinterFailureCode.truncatedWrite ||
            code == PrinterFailureCode.unknownMidPrint ||
            code == PrinterFailureCode.ioError);
    return PrinterException(
      failureCode: uncertain && code == PrinterFailureCode.ioError
          ? PrinterFailureCode.unknownMidPrint
          : code,
      message: e.message ?? 'Gangguan printer Bluetooth (${e.code}).',
      isUncertainOutcome: uncertain,
    );
  }
}

/// Driver resmi untuk printer thermal Bluetooth (AccessGO oranye & ESC/POS BT lainnya).
class AccessGoBluetoothDriver implements PrinterDriver {
  AccessGoBluetoothDriver({BluetoothPrinterTransport? transport})
    : _transport = transport ?? const MethodChannelBluetoothTransport();

  final BluetoothPrinterTransport _transport;

  @override
  PrinterConnectionType get connectionType => PrinterConnectionType.bluetooth;

  @override
  Future<bool> requestPermissions() => _transport.requestPermissions();

  @override
  Future<List<PrinterDevice>> discoverDevices() async {
    final granted = await _transport.requestPermissions();
    if (!granted) {
      throw const PrinterException(
        failureCode: PrinterFailureCode.bluetoothPermissionDenied,
        message: 'Izin Bluetooth belum diberikan.',
      );
    }
    return _transport.scanAndBondedDevices();
  }

  @override
  Future<PrinterConnection> openConnection(PrinterProfile profile) async {
    if (profile.connectionType != PrinterConnectionType.bluetooth) {
      throw const PrinterException(
        failureCode: PrinterFailureCode.invalidConfiguration,
        message: 'Profil ini bukan printer Bluetooth.',
      );
    }
    if (profile.deviceAddress.trim().isEmpty) {
      throw const PrinterException(
        failureCode: PrinterFailureCode.invalidConfiguration,
        message: 'Alamat MAC Bluetooth printer belum diisi.',
      );
    }
    return _BluetoothPrinterConnection(profile: profile, transport: _transport);
  }
}

class _BluetoothPrinterConnection implements PrinterConnection {
  _BluetoothPrinterConnection({
    required this.profile,
    required this._transport,
  });

  @override
  final PrinterProfile profile;

  final BluetoothPrinterTransport _transport;
  PrinterConnectionStatus _status = PrinterConnectionStatus.disconnected;

  @override
  PrinterConnectionStatus get status => _status;

  @override
  Future<void> connect({Duration timeout = const Duration(seconds: 10)}) async {
    final granted = await _transport.requestPermissions();
    if (!granted) {
      _status = PrinterConnectionStatus.error;
      throw const PrinterException(
        failureCode: PrinterFailureCode.bluetoothPermissionDenied,
        message: 'Izin Bluetooth ditolak.',
      );
    }

    _status = PrinterConnectionStatus.connecting;
    try {
      await _transport.connect(profile.deviceAddress.trim(), timeoutMs: timeout.inMilliseconds);
      final alive = await _transport.isConnected();
      if (!alive) {
        _status = PrinterConnectionStatus.error;
        throw const PrinterException(
          failureCode: PrinterFailureCode.printerOff,
          message: 'Socket Bluetooth tidak terhubung ke printer.',
        );
      }
      _status = PrinterConnectionStatus.connected;
    } on PrinterException {
      _status = PrinterConnectionStatus.error;
      rethrow;
    } catch (e) {
      _status = PrinterConnectionStatus.error;
      throw PrinterException(
        failureCode: PrinterFailureCode.bluetoothDisconnected,
        message: 'Gagal terhubung ke printer Bluetooth: $e',
      );
    }
  }

  @override
  Future<void> disconnect() async {
    await _transport.disconnect();
    _status = PrinterConnectionStatus.disconnected;
  }

  @override
  Future<PrinterHardwareStatus> queryStatus() async {
    final alive = await _transport.isConnected();
    return PrinterHardwareStatus(
      online: alive,
      statusSupported: false,
      detail: alive ? 'Socket Bluetooth SPP terhubung' : 'Bluetooth terputus',
    );
  }

  @override
  Future<int> writeBytes(
    Uint8List bytes, {
    Duration timeout = const Duration(seconds: 12),
  }) async {
    if (bytes.isEmpty) return 0;
    if (_status != PrinterConnectionStatus.connected || !(await _transport.isConnected())) {
      throw const PrinterException(
        failureCode: PrinterFailureCode.bluetoothDisconnected,
        message: 'Printer Bluetooth belum terhubung.',
      );
    }

    final chunkSize = profile.capabilities.maxChunkBytes.clamp(64, 1024);
    var sent = 0;

    try {
      while (sent < bytes.length) {
        final end = (sent + chunkSize < bytes.length) ? sent + chunkSize : bytes.length;
        final chunk = Uint8List.sublistView(bytes, sent, end);
        final written = await _transport.writeChunk(chunk, timeoutMs: timeout.inMilliseconds);
        if (written <= 0 || written < chunk.length) {
          _status = PrinterConnectionStatus.error;
          throw PrinterException(
            failureCode: PrinterFailureCode.truncatedWrite,
            message:
                'Data Bluetooth terpotong ($written/${chunk.length} byte pada offset $sent).',
            isUncertainOutcome: sent > 0 || written > 0,
          );
        }
        sent += written;
      }
      return sent;
    } on PrinterException catch (e) {
      _status = PrinterConnectionStatus.error;
      if (sent > 0 && !e.isUncertainOutcome) {
        throw PrinterException(
          failureCode: PrinterFailureCode.unknownMidPrint,
          message: e.message,
          isUncertainOutcome: true,
        );
      }
      rethrow;
    } catch (e) {
      _status = PrinterConnectionStatus.error;
      throw PrinterException(
        failureCode:
            sent > 0 ? PrinterFailureCode.unknownMidPrint : PrinterFailureCode.bluetoothDisconnected,
        message: 'Pengiriman data Bluetooth terhenti: $e',
        isUncertainOutcome: sent > 0,
      );
    }
  }
}
