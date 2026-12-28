import 'package:flutter/foundation.dart';

import '../../../core/utils/idempotency.dart';
import '../../receipt/domain/receipt_models.dart';
import '../domain/esc_pos_renderer.dart';
import '../domain/printer_contracts.dart';
import '../domain/printer_models.dart';
import '../data/printer_repository.dart';

/// Mengelola seluruh siklus printer & pekerjaan cetak (terpisah 100% dari checkout).
///
/// Jaminan keselamatan transaksi:
/// - Print job memakai UUID job sendiri (TIDAK PERNAH memakai `Idempotency-Key` checkout).
/// - Kegagalan atau terputusnya printer tidak pernah membatalkan atau mengulang checkout.
/// - Apabila koneksi terputus di tengah pengiriman data (`isUncertainOutcome == true`),
///   status menjadi `UNKNOWN` dan aplikasi TIDAK melakukan auto-retry untuk mencegah struk ganda.
class PrinterController extends ChangeNotifier {
  PrinterController({
    required this._repository,
    required this._bluetoothDriver,
    required this._usbDriver,
    this._renderer = const EscPosReceiptRenderer(),
  });

  final PrinterRepository _repository;
  final PrinterDriver _bluetoothDriver;
  final PrinterDriver _usbDriver;
  final EscPosReceiptRenderer _renderer;

  List<PrinterProfile> _profiles = const [];
  List<PrintJob> _recentJobs = const [];
  List<PrinterDevice> _discoveredBluetooth = const [];
  List<PrinterDevice> _discoveredUsb = const [];

  bool _busy = false;
  bool _scanning = false;
  String? _statusMessage;
  String? _errorMessage;

  List<PrinterProfile> get profiles => List.unmodifiable(_profiles);
  List<PrintJob> get recentJobs => List.unmodifiable(_recentJobs);
  List<PrinterDevice> get discoveredBluetooth => List.unmodifiable(_discoveredBluetooth);
  List<PrinterDevice> get discoveredUsb => List.unmodifiable(_discoveredUsb);
  bool get isBusy => _busy;
  bool get isScanning => _scanning;
  String? get statusMessage => _statusMessage;
  String? get errorMessage => _errorMessage;

  PrinterProfile? get activeProfile {
    for (final p in _profiles) {
      if (p.isActive) return p;
    }
    return _profiles.isEmpty ? null : _profiles.first;
  }

  PrinterDriver _driverFor(PrinterConnectionType type) {
    return type == PrinterConnectionType.usbWired ? _usbDriver : _bluetoothDriver;
  }

  Future<void> initialize() async {
    await _repository.markInterruptedPrintingJobsAsUnknown();
    await reload();
  }

  Future<void> reload() async {
    _profiles = await _repository.listProfiles();
    _recentJobs = await _repository.listRecentPrintJobs();
    notifyListeners();
  }

  Future<List<PrintJob>> jobsForSale(String saleId) {
    return _repository.listPrintJobsForSale(saleId);
  }

  List<String> buildReceiptPreview({
    required DigitalReceipt receipt,
    PrinterProfile? profile,
    String? cashierName,
    bool isReprint = false,
  }) {
    final target = profile ?? activeProfile ?? _fallbackPreviewProfile();
    return _renderer.renderPreviewLines(
      receipt: receipt,
      profile: target,
      cashierName: cashierName,
      isReprint: isReprint,
    );
  }

  Future<void> scanBluetoothDevices() async {
    if (_scanning) return;
    _scanning = true;
    _errorMessage = null;
    _statusMessage = null;
    notifyListeners();

    try {
      _discoveredBluetooth = await _bluetoothDriver.discoverDevices();
      if (_discoveredBluetooth.isEmpty) {
        _statusMessage =
            'Tidak ada perangkat Bluetooth ditemukan. Pastikan printer AccessGO menyala dan sudah dipasangkan di pengaturan Bluetooth Android.';
      }
    } on PrinterException catch (e) {
      _errorMessage = e.userMessage;
    } catch (e) {
      _errorMessage = 'Gagal memindai Bluetooth: $e';
    } finally {
      _scanning = false;
      notifyListeners();
    }
  }

  Future<void> scanUsbDevices() async {
    if (_scanning) return;
    _scanning = true;
    _errorMessage = null;
    _statusMessage = null;
    notifyListeners();

    try {
      _discoveredUsb = await _usbDriver.discoverDevices();
      if (_discoveredUsb.isEmpty) {
        _statusMessage =
            'Tidak ada perangkat USB terdeteksi. Hubungkan printer EPPOS menggunakan kabel USB OTG Android yang mendukung USB Host.';
      }
    } on PrinterException catch (e) {
      _errorMessage = e.userMessage;
    } catch (e) {
      _errorMessage = 'Gagal mendeteksi perangkat USB: $e';
    } finally {
      _scanning = false;
      notifyListeners();
    }
  }

  Future<PrinterProfile> savePrinter({
    String? existingId,
    required String name,
    required PrinterVendorPreset vendorPreset,
    required PrinterConnectionType connectionType,
    required String deviceAddress,
    String? deviceLabel,
    int? usbVendorId,
    int? usbProductId,
    required PaperWidthMm paperWidth,
    int? customCharsPerLine,
    int feedLines = 3,
    int densityLevel = 1,
    bool? supportsCut,
    bool? supportsStatusQuery,
    bool makeActive = false,
  }) async {
    final now = DateTime.now().toUtc().toIso8601String();
    final existing = existingId == null
        ? null
        : _profiles.where((p) => p.id == existingId).firstOrNull;
    final defaultCaps = PrinterCapabilities.forPreset(vendorPreset);
    final caps = (existing?.capabilities ?? defaultCaps).copyWith(
      supportsCut: supportsCut ?? defaultCaps.supportsCut,
      supportsStatusQuery: supportsStatusQuery ?? defaultCaps.supportsStatusQuery,
    );

    final profile = PrinterProfile(
      id: existing?.id ?? IdempotencyHelper.generateUuidV4(),
      name: name.trim(),
      vendorPreset: vendorPreset,
      connectionType: connectionType,
      deviceAddress: deviceAddress.trim(),
      deviceLabel: deviceLabel ?? existing?.deviceLabel,
      usbVendorId: usbVendorId ?? existing?.usbVendorId,
      usbProductId: usbProductId ?? existing?.usbProductId,
      paperWidth: paperWidth,
      charsPerLine: (customCharsPerLine ?? paperWidth.defaultCharsPerLine).clamp(24, 64),
      feedLines: feedLines.clamp(0, 10),
      densityLevel: densityLevel.clamp(0, 3),
      capabilities: caps,
      isActive: makeActive || (existing?.isActive ?? false),
      lastConnectionStatus: existing?.lastConnectionStatus ?? PrinterConnectionStatus.disconnected,
      lastConnectedAt: existing?.lastConnectedAt,
      lastError: existing?.lastError,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    );

    await _repository.saveProfile(profile, makeActive: makeActive);
    await reload();
    return profile;
  }

  Future<void> selectActivePrinter(String profileId) async {
    _errorMessage = null;
    await _repository.setActiveProfile(profileId);
    await reload();
  }

  Future<void> deletePrinter(String profileId) async {
    _errorMessage = null;
    await _repository.deleteProfile(profileId);
    await reload();
  }

  Future<bool> testConnection(PrinterProfile profile) async {
    if (_busy) return false;
    _busy = true;
    _errorMessage = null;
    _statusMessage = null;
    notifyListeners();

    PrinterConnection? conn;
    try {
      final driver = _driverFor(profile.connectionType);
      conn = await driver.openConnection(profile);
      await conn.connect();
      final hw = await conn.queryStatus();
      if (!hw.online) {
        throw const PrinterException(
          failureCode: PrinterFailureCode.printerOff,
          message: 'Printer tidak merespons status online.',
        );
      }
      await _repository.updateConnectionState(
        profile.id,
        status: PrinterConnectionStatus.connected,
      );
      _statusMessage = 'Koneksi ke "${profile.name}" berhasil diverifikasi.';
      return true;
    } on PrinterException catch (e) {
      await _repository.updateConnectionState(
        profile.id,
        status: PrinterConnectionStatus.error,
        error: e.userMessage,
      );
      _errorMessage = e.userMessage;
      return false;
    } catch (e) {
      final msg = 'Tes koneksi gagal: $e';
      await _repository.updateConnectionState(
        profile.id,
        status: PrinterConnectionStatus.error,
        error: msg,
      );
      _errorMessage = msg;
      return false;
    } finally {
      await conn?.disconnect();
      _busy = false;
      await reload();
    }
  }

  Future<PrintJobResult> printTestReceipt(
    PrinterProfile profile, {
    String storeName = 'Cahaya Maspul',
  }) async {
    final bytes = _renderer.renderTestReceiptBytes(profile: profile, storeName: storeName);
    return _executePrintJob(
      profile: profile,
      saleId: null,
      receiptNumber: 'TEST-${DateTime.now().millisecondsSinceEpoch}',
      payloadBytes: bytes,
      isReprint: false,
      isTestPrint: true,
    );
  }

  /// Mencetak struk transaksi yang SUDAH dikonfirmasi server.
  /// Tidak pernah membuat/mengubah transaksi dan tidak pernah auto-retry saat `UNKNOWN`.
  Future<PrintJobResult> printReceipt({
    required DigitalReceipt receipt,
    PrinterProfile? targetProfile,
    String? cashierName,
    bool isReprint = false,
  }) async {
    final profile = targetProfile ?? activeProfile;
    if (profile == null) {
      final now = DateTime.now().toUtc().toIso8601String();
      const err = PrinterException(
        failureCode: PrinterFailureCode.noActivePrinter,
        message: 'Belum ada printer aktif yang dikonfigurasi.',
      );
      final failedJob = PrintJob(
        id: IdempotencyHelper.generateUuidV4(),
        saleId: receipt.sale.id,
        receiptNumber: receipt.sale.receiptNumber,
        printerNameSnapshot: 'Belum ada printer',
        connectionType: PrinterConnectionType.bluetooth,
        paperWidth: PaperWidthMm.mm58,
        status: PrintJobStatus.failed,
        attemptCount: 1,
        isReprint: isReprint,
        errorCode: err.failureCode.code,
        errorMessage: err.userMessage,
        createdAt: now,
        updatedAt: now,
        completedAt: now,
      );
      await _repository.insertPrintJob(failedJob);
      _errorMessage = err.userMessage;
      await reload();
      return PrintJobResult(job: failedJob, bytesSent: 0);
    }

    final bytes = _renderer.renderReceiptBytes(
      receipt: receipt,
      profile: profile,
      cashierName: cashierName,
      isReprint: isReprint,
    );
    return _executePrintJob(
      profile: profile,
      saleId: receipt.sale.id,
      receiptNumber: receipt.sale.receiptNumber,
      payloadBytes: bytes,
      isReprint: isReprint,
      isTestPrint: false,
    );
  }

  Future<PrintJobResult> _executePrintJob({
    required PrinterProfile profile,
    required String? saleId,
    required String receiptNumber,
    required Uint8List payloadBytes,
    required bool isReprint,
    required bool isTestPrint,
  }) async {
    _busy = true;
    _errorMessage = null;
    _statusMessage = null;
    notifyListeners();

    final now = DateTime.now().toUtc().toIso8601String();
    final existingSaleJobs = saleId != null ? await _repository.listPrintJobsForSale(saleId) : const <PrintJob>[];
    final jobId = IdempotencyHelper.generateUuidV4();

    // 1. QUEUED — tercatat di SQLite sebelum mulai terhubung ke printer
    final queuedJob = PrintJob(
      id: jobId,
      saleId: saleId,
      receiptNumber: receiptNumber,
      printerProfileId: profile.id,
      printerNameSnapshot: profile.name,
      connectionType: profile.connectionType,
      paperWidth: profile.paperWidth,
      status: PrintJobStatus.queued,
      attemptCount: existingSaleJobs.length + 1,
      isReprint: isReprint,
      isTestPrint: isTestPrint,
      createdAt: now,
      updatedAt: now,
    );
    await _repository.insertPrintJob(queuedJob);

    PrinterConnection? conn;
    var sent = 0;
    try {
      final driver = _driverFor(profile.connectionType);
      conn = await driver.openConnection(profile);
      await conn.connect();
      await _repository.updateConnectionState(
        profile.id,
        status: PrinterConnectionStatus.connected,
      );

      // 2. PRINTING — mulai mengirim byte ESC/POS
      await _repository.updatePrintJobStatus(jobId, status: PrintJobStatus.printing);
      sent = await conn.writeBytes(payloadBytes);

      // 3. SUCCESS
      await _repository.updatePrintJobStatus(jobId, status: PrintJobStatus.success);
      _statusMessage = isTestPrint
          ? 'Test receipt berhasil dicetak pada "${profile.name}".'
          : 'Struk $receiptNumber berhasil dicetak pada "${profile.name}".';

      final doneJob = PrintJob(
        id: jobId,
        saleId: saleId,
        receiptNumber: receiptNumber,
        printerProfileId: profile.id,
        printerNameSnapshot: profile.name,
        connectionType: profile.connectionType,
        paperWidth: profile.paperWidth,
        status: PrintJobStatus.success,
        attemptCount: queuedJob.attemptCount,
        isReprint: isReprint,
        isTestPrint: isTestPrint,
        createdAt: now,
        updatedAt: DateTime.now().toUtc().toIso8601String(),
        completedAt: DateTime.now().toUtc().toIso8601String(),
      );
      return PrintJobResult(job: doneJob, bytesSent: sent);
    } on PrinterException catch (e) {
      final finalStatus = e.isUncertainOutcome ? PrintJobStatus.unknown : PrintJobStatus.failed;
      await _repository.updatePrintJobStatus(
        jobId,
        status: finalStatus,
        errorCode: e.failureCode.code,
        errorMessage: e.userMessage,
      );
      await _repository.updateConnectionState(
        profile.id,
        status: PrinterConnectionStatus.error,
        error: e.userMessage,
      );
      _errorMessage = e.userMessage;

      final errJob = PrintJob(
        id: jobId,
        saleId: saleId,
        receiptNumber: receiptNumber,
        printerProfileId: profile.id,
        printerNameSnapshot: profile.name,
        connectionType: profile.connectionType,
        paperWidth: profile.paperWidth,
        status: finalStatus,
        attemptCount: queuedJob.attemptCount,
        isReprint: isReprint,
        isTestPrint: isTestPrint,
        errorCode: e.failureCode.code,
        errorMessage: e.userMessage,
        createdAt: now,
        updatedAt: DateTime.now().toUtc().toIso8601String(),
        completedAt: DateTime.now().toUtc().toIso8601String(),
      );
      return PrintJobResult(job: errJob, bytesSent: sent);
    } catch (e) {
      final msg = 'Gagal mencetak struk: $e';
      final finalStatus = sent > 0 ? PrintJobStatus.unknown : PrintJobStatus.failed;
      await _repository.updatePrintJobStatus(
        jobId,
        status: finalStatus,
        errorCode: sent > 0
            ? PrinterFailureCode.unknownMidPrint.code
            : PrinterFailureCode.ioError.code,
        errorMessage: msg,
      );
      await _repository.updateConnectionState(
        profile.id,
        status: PrinterConnectionStatus.error,
        error: msg,
      );
      _errorMessage = msg;

      final errJob = PrintJob(
        id: jobId,
        saleId: saleId,
        receiptNumber: receiptNumber,
        printerProfileId: profile.id,
        printerNameSnapshot: profile.name,
        connectionType: profile.connectionType,
        paperWidth: profile.paperWidth,
        status: finalStatus,
        attemptCount: queuedJob.attemptCount,
        isReprint: isReprint,
        isTestPrint: isTestPrint,
        errorCode: sent > 0
            ? PrinterFailureCode.unknownMidPrint.code
            : PrinterFailureCode.ioError.code,
        errorMessage: msg,
        createdAt: now,
        updatedAt: DateTime.now().toUtc().toIso8601String(),
        completedAt: DateTime.now().toUtc().toIso8601String(),
      );
      return PrintJobResult(job: errJob, bytesSent: sent);
    } finally {
      await conn?.disconnect();
      _busy = false;
      await reload();
    }
  }

  PrinterProfile _fallbackPreviewProfile() {
    final now = DateTime.now().toUtc().toIso8601String();
    return PrinterProfile(
      id: 'preview-default',
      name: 'Preview 58 mm',
      vendorPreset: PrinterVendorPreset.generic,
      connectionType: PrinterConnectionType.bluetooth,
      deviceAddress: '',
      paperWidth: PaperWidthMm.mm58,
      charsPerLine: 32,
      capabilities: PrinterCapabilities.forPreset(PrinterVendorPreset.generic),
      createdAt: now,
      updatedAt: now,
    );
  }
}
