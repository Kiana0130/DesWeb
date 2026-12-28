import 'dart:async';

import 'package:flutter/services.dart';

import '../domain/printer_contracts.dart';
import '../domain/printer_models.dart';

/// Port transport tingkat rendah untuk printer kabel Android USB Host / OTG (EPPOS wired).
abstract class UsbWiredPrinterTransport {
  Future<List<PrinterDevice>> listAttachedUsbDevices();
  Future<bool> requestUsbPermission(String deviceAddress, {int? vendorId, int? productId});
  Future<void> openDevice(
    String deviceAddress, {
    int? vendorId,
    int? productId,
    required int timeoutMs,
  });
  Future<void> closeDevice();
  Future<int> bulkWrite(Uint8List bytes, {required int timeoutMs});
  Future<PrinterHardwareStatus> queryPrinterStatus();
  Future<bool> isDeviceOpen();
}

class MethodChannelUsbWiredTransport implements UsbWiredPrinterTransport {
  const MethodChannelUsbWiredTransport({
    MethodChannel? channel,
  }) : _channel = channel ?? const MethodChannel('com.cahayamaspul.pos/printer_usb');

  final MethodChannel _channel;

  @override
  Future<List<PrinterDevice>> listAttachedUsbDevices() async {
    try {
      final rawList = await _channel.invokeMethod<List<Object?>>('listDevices') ?? const [];
      return rawList
          .whereType<Map<Object?, Object?>>()
          .map(
            (m) => PrinterDevice.fromPlatformMap(
              m,
              connectionType: PrinterConnectionType.usbWired,
            ),
          )
          .where((d) => d.address.trim().isNotEmpty)
          .toList();
    } on PlatformException catch (e) {
      throw _mapPlatformException(e);
    } on MissingPluginException {
      throw const PrinterException(
        failureCode: PrinterFailureCode.deviceNotFound,
        message: 'Android USB Host/OTG hanya tersedia pada perangkat Android.',
      );
    }
  }

  @override
  Future<bool> requestUsbPermission(
    String deviceAddress, {
    int? vendorId,
    int? productId,
  }) async {
    try {
      final granted = await _channel.invokeMethod<bool>('requestPermission', {
        'address': deviceAddress,
        'vendorId': vendorId,
        'productId': productId,
      });
      return granted == true;
    } on PlatformException catch (e) {
      throw _mapPlatformException(e);
    } on MissingPluginException {
      throw const PrinterException(
        failureCode: PrinterFailureCode.usbPermissionDenied,
        message: 'Izin Android USB Host hanya tersedia di perangkat Android.',
      );
    }
  }

  @override
  Future<void> openDevice(
    String deviceAddress, {
    int? vendorId,
    int? productId,
    required int timeoutMs,
  }) async {
    try {
      await _channel
          .invokeMethod<void>('connect', {
            'address': deviceAddress,
            'vendorId': vendorId,
            'productId': productId,
            'timeoutMs': timeoutMs,
          })
          .timeout(Duration(milliseconds: timeoutMs + 2000));
    } on TimeoutException {
      throw const PrinterException(
        failureCode: PrinterFailureCode.timeout,
        message: 'Membuka koneksi USB printer melebihi batas waktu.',
      );
    } on PlatformException catch (e) {
      throw _mapPlatformException(e);
    } on MissingPluginException {
      throw const PrinterException(
        failureCode: PrinterFailureCode.deviceNotFound,
        message: 'Koneksi USB Host hanya tersedia di perangkat Android.',
      );
    }
  }

  @override
  Future<void> closeDevice() async {
    try {
      await _channel.invokeMethod<void>('disconnect');
    } catch (_) {
      // Abaikan error ketika kabel USB sudah dicabut
    }
  }

  @override
  Future<int> bulkWrite(Uint8List bytes, {required int timeoutMs}) async {
    try {
      final written = await _channel
          .invokeMethod<int>('write', {'bytes': bytes, 'timeoutMs': timeoutMs})
          .timeout(Duration(milliseconds: timeoutMs + 2000));
      return written ?? 0;
    } on TimeoutException {
      throw const PrinterException(
        failureCode: PrinterFailureCode.timeout,
        message: 'Pengiriman data USB printer melebihi batas waktu.',
        isUncertainOutcome: true,
      );
    } on PlatformException catch (e) {
      throw _mapPlatformException(e, duringWrite: true);
    } on MissingPluginException {
      throw const PrinterException(
        failureCode: PrinterFailureCode.deviceNotFound,
        message: 'Pengiriman USB Host hanya tersedia di perangkat Android.',
      );
    }
  }

  @override
  Future<PrinterHardwareStatus> queryPrinterStatus() async {
    try {
      final raw = await _channel.invokeMethod<Map<Object?, Object?>>('queryStatus');
      if (raw == null) {
        return const PrinterHardwareStatus(online: false, statusSupported: false);
      }
      final map = raw.map((k, v) => MapEntry(k.toString(), v));
      return PrinterHardwareStatus(
        online: map['online'] == true,
        paperOut: map['paperOut'] == true,
        coverOpen: map['coverOpen'] == true,
        statusSupported: map['statusSupported'] == true,
        detail: map['detail']?.toString(),
      );
    } on PlatformException catch (e) {
      throw _mapPlatformException(e);
    } catch (_) {
      return const PrinterHardwareStatus(online: false, statusSupported: false);
    }
  }

  @override
  Future<bool> isDeviceOpen() async {
    try {
      final open = await _channel.invokeMethod<bool>('isConnected');
      return open == true;
    } catch (_) {
      return false;
    }
  }

  static PrinterException _mapPlatformException(PlatformException e, {bool duringWrite = false}) {
    final code = PrinterFailureCode.fromCode(e.code);
    final uncertain = duringWrite &&
        (code == PrinterFailureCode.usbUnplugged ||
            code == PrinterFailureCode.timeout ||
            code == PrinterFailureCode.truncatedWrite ||
            code == PrinterFailureCode.unknownMidPrint ||
            code == PrinterFailureCode.ioError);
    return PrinterException(
      failureCode: uncertain && code == PrinterFailureCode.ioError
          ? PrinterFailureCode.unknownMidPrint
          : code,
      message: e.message ?? 'Gangguan printer USB (${e.code}).',
      isUncertainOutcome: uncertain,
    );
  }
}

/// Driver resmi untuk printer thermal kabel/wired (EPPOS hitam/biru via Android USB Host/OTG).
class EpposUsbWiredDriver implements PrinterDriver {
  EpposUsbWiredDriver({UsbWiredPrinterTransport? transport})
    : _transport = transport ?? const MethodChannelUsbWiredTransport();

  final UsbWiredPrinterTransport _transport;

  @override
  PrinterConnectionType get connectionType => PrinterConnectionType.usbWired;

  @override
  Future<bool> requestPermissions() async {
    // Izin USB Android bersifat per-perangkat (UsbManager.requestPermission),
    // sehingga verifikasi ketersediaan daftar USB berjalan tanpa permission global.
    return true;
  }

  @override
  Future<List<PrinterDevice>> discoverDevices() => _transport.listAttachedUsbDevices();

  @override
  Future<PrinterConnection> openConnection(PrinterProfile profile) async {
    if (profile.connectionType != PrinterConnectionType.usbWired) {
      throw const PrinterException(
        failureCode: PrinterFailureCode.invalidConfiguration,
        message: 'Profil ini bukan printer kabel / USB.',
      );
    }
    if (profile.deviceAddress.trim().isEmpty &&
        (profile.usbVendorId == null || profile.usbProductId == null)) {
      throw const PrinterException(
        failureCode: PrinterFailureCode.invalidConfiguration,
        message: 'Identitas perangkat USB printer belum ditentukan.',
      );
    }
    return _UsbWiredPrinterConnection(profile: profile, transport: _transport);
  }
}

class _UsbWiredPrinterConnection implements PrinterConnection {
  _UsbWiredPrinterConnection({
    required this.profile,
    required this._transport,
  });

  @override
  final PrinterProfile profile;

  final UsbWiredPrinterTransport _transport;
  PrinterConnectionStatus _status = PrinterConnectionStatus.disconnected;

  @override
  PrinterConnectionStatus get status => _status;

  @override
  Future<void> connect({Duration timeout = const Duration(seconds: 10)}) async {
    _status = PrinterConnectionStatus.connecting;
    try {
      final permitted = await _transport.requestUsbPermission(
        profile.deviceAddress.trim(),
        vendorId: profile.usbVendorId,
        productId: profile.usbProductId,
      );
      if (!permitted) {
        _status = PrinterConnectionStatus.error;
        throw const PrinterException(
          failureCode: PrinterFailureCode.usbPermissionDenied,
          message: 'Izin akses USB Host ditolak oleh pengguna.',
        );
      }

      await _transport.openDevice(
        profile.deviceAddress.trim(),
        vendorId: profile.usbVendorId,
        productId: profile.usbProductId,
        timeoutMs: timeout.inMilliseconds,
      );

      final open = await _transport.isDeviceOpen();
      if (!open) {
        _status = PrinterConnectionStatus.error;
        throw const PrinterException(
          failureCode: PrinterFailureCode.usbUnplugged,
          message: 'Koneksi USB printer tidak terbuka.',
        );
      }

      if (profile.capabilities.supportsStatusQuery) {
        final hwStatus = await _transport.queryPrinterStatus();
        if (hwStatus.statusSupported) {
          if (hwStatus.coverOpen) {
            await _transport.closeDevice();
            _status = PrinterConnectionStatus.error;
            throw const PrinterException(
              failureCode: PrinterFailureCode.coverOpen,
              message: 'Cover printer EPPOS terbuka.',
            );
          }
          if (hwStatus.paperOut) {
            await _transport.closeDevice();
            _status = PrinterConnectionStatus.error;
            throw const PrinterException(
              failureCode: PrinterFailureCode.paperOut,
              message: 'Kertas pada printer EPPOS habis.',
            );
          }
        }
      }

      _status = PrinterConnectionStatus.connected;
    } on PrinterException {
      _status = PrinterConnectionStatus.error;
      rethrow;
    } catch (e) {
      _status = PrinterConnectionStatus.error;
      throw PrinterException(
        failureCode: PrinterFailureCode.usbUnplugged,
        message: 'Gagal membuka printer USB: $e',
      );
    }
  }

  @override
  Future<void> disconnect() async {
    await _transport.closeDevice();
    _status = PrinterConnectionStatus.disconnected;
  }

  @override
  Future<PrinterHardwareStatus> queryStatus() async {
    if (!(await _transport.isDeviceOpen())) {
      return const PrinterHardwareStatus(
        online: false,
        statusSupported: false,
        detail: 'Perangkat USB terputus',
      );
    }
    return _transport.queryPrinterStatus();
  }

  @override
  Future<int> writeBytes(
    Uint8List bytes, {
    Duration timeout = const Duration(seconds: 12),
  }) async {
    if (bytes.isEmpty) return 0;
    if (_status != PrinterConnectionStatus.connected || !(await _transport.isDeviceOpen())) {
      throw const PrinterException(
        failureCode: PrinterFailureCode.usbUnplugged,
        message: 'Printer USB belum terhubung.',
      );
    }

    final chunkSize = profile.capabilities.maxChunkBytes.clamp(64, 4096);
    var sent = 0;

    try {
      while (sent < bytes.length) {
        final end = (sent + chunkSize < bytes.length) ? sent + chunkSize : bytes.length;
        final chunk = Uint8List.sublistView(bytes, sent, end);
        final written = await _transport.bulkWrite(chunk, timeoutMs: timeout.inMilliseconds);
        if (written <= 0 || written < chunk.length) {
          _status = PrinterConnectionStatus.error;
          throw PrinterException(
            failureCode: PrinterFailureCode.truncatedWrite,
            message: 'Transfer USB terpotong ($written/${chunk.length} byte pada offset $sent).',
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
        failureCode: sent > 0 ? PrinterFailureCode.unknownMidPrint : PrinterFailureCode.usbUnplugged,
        message: 'Pengiriman data USB terhenti: $e',
        isUncertainOutcome: sent > 0,
      );
    }
  }
}
