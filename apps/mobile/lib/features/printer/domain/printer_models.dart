enum PrinterConnectionType {
  bluetooth('BLUETOOTH', 'Bluetooth'),
  usbWired('USB_WIRED', 'Kabel / USB OTG');

  const PrinterConnectionType(this.code, this.label);

  final String code;
  final String label;

  static PrinterConnectionType fromCode(String? raw) {
    return switch (raw?.toUpperCase()) {
      'USB_WIRED' => PrinterConnectionType.usbWired,
      _ => PrinterConnectionType.bluetooth,
    };
  }
}

enum PrinterVendorPreset {
  accessGoBluetooth('ACCESSGO_BT', 'AccessGO (Bluetooth)'),
  epposWired('EPPOS_WIRED', 'EPPOS (Kabel / USB)'),
  generic('GENERIC', 'ESC/POS Umum');

  const PrinterVendorPreset(this.code, this.label);

  final String code;
  final String label;

  static PrinterVendorPreset fromCode(String? raw) {
    return switch (raw?.toUpperCase()) {
      'ACCESSGO_BT' => PrinterVendorPreset.accessGoBluetooth,
      'EPPOS_WIRED' => PrinterVendorPreset.epposWired,
      _ => PrinterVendorPreset.generic,
    };
  }
}

enum PaperWidthMm {
  mm58(58, 32, '58 mm (32 kolom)'),
  mm80(80, 48, '80 mm (48 kolom)');

  const PaperWidthMm(this.millimeters, this.defaultCharsPerLine, this.label);

  final int millimeters;
  final int defaultCharsPerLine;
  final String label;

  static PaperWidthMm fromMillimeters(int? mm) {
    return mm == 80 ? PaperWidthMm.mm80 : PaperWidthMm.mm58;
  }
}

enum PrinterConnectionStatus {
  disconnected('DISCONNECTED', 'Terputus'),
  connecting('CONNECTING', 'Menghubungkan'),
  connected('CONNECTED', 'Terhubung'),
  error('ERROR', 'Gangguan');

  const PrinterConnectionStatus(this.code, this.label);

  final String code;
  final String label;

  static PrinterConnectionStatus fromCode(String? raw) {
    return switch (raw?.toUpperCase()) {
      'CONNECTED' => PrinterConnectionStatus.connected,
      'CONNECTING' => PrinterConnectionStatus.connecting,
      'ERROR' => PrinterConnectionStatus.error,
      _ => PrinterConnectionStatus.disconnected,
    };
  }
}

enum PrintJobStatus {
  queued('QUEUED', 'Dalam Antrean'),
  printing('PRINTING', 'Sedang Mencetak'),
  success('SUCCESS', 'Berhasil'),
  failed('FAILED', 'Gagal'),
  unknown('UNKNOWN', 'Status Tidak Diketahui');

  const PrintJobStatus(this.code, this.label);

  final String code;
  final String label;

  bool get isTerminal =>
      this == PrintJobStatus.success ||
      this == PrintJobStatus.failed ||
      this == PrintJobStatus.unknown;

  static PrintJobStatus fromCode(String? raw) {
    return switch (raw?.toUpperCase()) {
      'QUEUED' => PrintJobStatus.queued,
      'PRINTING' => PrintJobStatus.printing,
      'SUCCESS' => PrintJobStatus.success,
      'FAILED' => PrintJobStatus.failed,
      'UNKNOWN' => PrintJobStatus.unknown,
      _ => PrintJobStatus.failed,
    };
  }
}

enum PrinterFailureCode {
  printerOff('PRINTER_OFF'),
  bluetoothDisabled('BLUETOOTH_DISABLED'),
  bluetoothDisconnected('BLUETOOTH_DISCONNECTED'),
  usbUnplugged('USB_UNPLUGGED'),
  bluetoothPermissionDenied('BLUETOOTH_PERMISSION_DENIED'),
  usbPermissionDenied('USB_PERMISSION_DENIED'),
  paperOut('PAPER_OUT'),
  coverOpen('COVER_OPEN'),
  unsupportedCommand('UNSUPPORTED_COMMAND'),
  truncatedWrite('TRUNCATED_WRITE'),
  timeout('PRINTER_TIMEOUT'),
  deviceNotFound('PRINTER_NOT_FOUND'),
  unknownMidPrint('PRINT_RESULT_UNKNOWN'),
  invalidConfiguration('INVALID_PRINTER_CONFIG'),
  noActivePrinter('NO_ACTIVE_PRINTER'),
  ioError('PRINTER_IO_ERROR');

  const PrinterFailureCode(this.code);

  final String code;

  static PrinterFailureCode fromCode(String? raw) {
    final upper = raw?.trim().toUpperCase() ?? '';
    for (final v in PrinterFailureCode.values) {
      if (v.code == upper) return v;
    }
    return PrinterFailureCode.ioError;
  }
}

/// Exception terstandar untuk seluruh kegagalan printer.
///
/// [isUncertainOutcome] bernilai `true` apabila data cetak sudah mulai terkirim ke
/// hardware lalu koneksi terputus / timeout di tengah jalan sehingga aplikasi tidak
/// dapat memastikan apakah struk fisik sempat tercetak -> status job menjadi `UNKNOWN`.
class PrinterException implements Exception {
  const PrinterException({
    required this.failureCode,
    required this.message,
    this.isUncertainOutcome = false,
  });

  final PrinterFailureCode failureCode;
  final String message;
  final bool isUncertainOutcome;

  String get userMessage {
    switch (failureCode) {
      case PrinterFailureCode.printerOff:
        return 'Printer tidak merespons atau dalam keadaan mati. Periksa daya printer lalu coba lagi.';
      case PrinterFailureCode.bluetoothDisabled:
        return 'Bluetooth pada perangkat Android belum aktif. Aktifkan Bluetooth lalu coba lagi.';
      case PrinterFailureCode.bluetoothDisconnected:
        return 'Koneksi Bluetooth ke printer terputus. Pastikan printer AccessGO menyala dan dalam jangkauan.';
      case PrinterFailureCode.usbUnplugged:
        return 'Printer kabel/USB terputus atau kabel OTG tercabut. Pasang kembali kabel lalu coba lagi.';
      case PrinterFailureCode.bluetoothPermissionDenied:
        return 'Izin Bluetooth ditolak. Izinkan akses Bluetooth pada pengaturan Android untuk mencetak.';
      case PrinterFailureCode.usbPermissionDenied:
        return 'Izin akses perangkat USB ditolak. Setujui dialog izin USB Android saat menghubungkan printer EPPOS.';
      case PrinterFailureCode.paperOut:
        return 'Kertas thermal pada printer habis. Ganti gulungan kertas lalu cetak ulang secara manual.';
      case PrinterFailureCode.coverOpen:
        return 'Penutup (cover) printer terbuka. Tutup rapat penutup printer lalu coba lagi.';
      case PrinterFailureCode.unsupportedCommand:
        return 'Sebagian perintah ESC/POS tidak didukung printer ini. Sesuaikan profil printer atau matikan fitur potong kertas.';
      case PrinterFailureCode.truncatedWrite:
        return 'Pengiriman data cetak terpotong di tengah proses. Periksa kertas struk fisik sebelum mencetak ulang.';
      case PrinterFailureCode.timeout:
        return 'Printer tidak merespons hingga batas waktu habis. Periksa kondisi printer dan kertas.';
      case PrinterFailureCode.deviceNotFound:
        return 'Perangkat printer tidak ditemukan. Pastikan printer sudah dipasangkan (Bluetooth) atau tersambung via USB OTG.';
      case PrinterFailureCode.unknownMidPrint:
        return 'Koneksi terputus saat mencetak sehingga hasil cetak tidak diketahui. Periksa struk fisik sebelum cetak ulang manual.';
      case PrinterFailureCode.noActivePrinter:
        return 'Belum ada printer aktif yang dipilih. Pilih atau tambahkan printer di menu Pengaturan Printer.';
      case PrinterFailureCode.invalidConfiguration:
      case PrinterFailureCode.ioError:
        return message;
    }
  }

  @override
  String toString() => 'PrinterException(${failureCode.code}): $message';
}

class PrinterCapabilities {
  const PrinterCapabilities({
    this.supportsBold = true,
    this.supportsDoubleSize = true,
    this.supportsCut = true,
    this.supportsStatusQuery = false,
    this.supportsDensityControl = false,
    this.maxChunkBytes = 512,
  });

  factory PrinterCapabilities.forPreset(PrinterVendorPreset preset) {
    switch (preset) {
      case PrinterVendorPreset.accessGoBluetooth:
        // Printer Bluetooth portabel umumnya memakai sobek manual (tear bar),
        // pengiriman chunk sedang agar buffer RFCOMM tidak meluap.
        return const PrinterCapabilities(
          supportsBold: true,
          supportsDoubleSize: true,
          supportsCut: false,
          supportsStatusQuery: false,
          supportsDensityControl: false,
          maxChunkBytes: 256,
        );
      case PrinterVendorPreset.epposWired:
        // Printer desktop/wired umumnya mendukung auto-cut (dapat dimatikan di profil)
        // dan transfer USB bulk lebih besar.
        return const PrinterCapabilities(
          supportsBold: true,
          supportsDoubleSize: true,
          supportsCut: true,
          supportsStatusQuery: true,
          supportsDensityControl: false,
          maxChunkBytes: 512,
        );
      case PrinterVendorPreset.generic:
        return const PrinterCapabilities(
          supportsBold: true,
          supportsDoubleSize: true,
          supportsCut: false,
          supportsStatusQuery: false,
          supportsDensityControl: false,
          maxChunkBytes: 256,
        );
    }
  }

  final bool supportsBold;
  final bool supportsDoubleSize;
  final bool supportsCut;
  final bool supportsStatusQuery;
  final bool supportsDensityControl;
  final int maxChunkBytes;

  PrinterCapabilities copyWith({
    bool? supportsBold,
    bool? supportsDoubleSize,
    bool? supportsCut,
    bool? supportsStatusQuery,
    bool? supportsDensityControl,
    int? maxChunkBytes,
  }) {
    return PrinterCapabilities(
      supportsBold: supportsBold ?? this.supportsBold,
      supportsDoubleSize: supportsDoubleSize ?? this.supportsDoubleSize,
      supportsCut: supportsCut ?? this.supportsCut,
      supportsStatusQuery: supportsStatusQuery ?? this.supportsStatusQuery,
      supportsDensityControl: supportsDensityControl ?? this.supportsDensityControl,
      maxChunkBytes: maxChunkBytes ?? this.maxChunkBytes,
    );
  }
}

/// Representasi perangkat fisik hasil pemindaian Bluetooth atau Android USB Host.
class PrinterDevice {
  const PrinterDevice({
    required this.connectionType,
    required this.address,
    required this.displayName,
    this.isPaired = false,
    this.usbVendorId,
    this.usbProductId,
    this.usbInterfaceClass,
    this.isUsbPrinterClass = false,
    this.hasUsbPermission = false,
    this.vendorHint,
  });

  factory PrinterDevice.fromPlatformMap(
    Map<Object?, Object?> raw, {
    required PrinterConnectionType connectionType,
  }) {
    final map = raw.map((k, v) => MapEntry(k.toString(), v));
    return PrinterDevice(
      connectionType: connectionType,
      address: map['address']?.toString() ?? '',
      displayName: map['displayName']?.toString() ??
          (connectionType == PrinterConnectionType.bluetooth
              ? 'Perangkat Bluetooth'
              : 'Perangkat USB'),
      isPaired: map['isPaired'] == true,
      usbVendorId: (map['usbVendorId'] as num?)?.toInt(),
      usbProductId: (map['usbProductId'] as num?)?.toInt(),
      usbInterfaceClass: (map['usbInterfaceClass'] as num?)?.toInt(),
      isUsbPrinterClass: map['isUsbPrinterClass'] == true,
      hasUsbPermission: map['hasUsbPermission'] == true,
      vendorHint: map['vendorHint']?.toString(),
    );
  }

  final PrinterConnectionType connectionType;
  final String address;
  final String displayName;
  final bool isPaired;
  final int? usbVendorId;
  final int? usbProductId;
  final int? usbInterfaceClass;
  final bool isUsbPrinterClass;
  final bool hasUsbPermission;
  final String? vendorHint;
}

class PrinterHardwareStatus {
  const PrinterHardwareStatus({
    required this.online,
    this.paperOut = false,
    this.coverOpen = false,
    this.statusSupported = false,
    this.detail,
  });

  final bool online;
  final bool paperOut;
  final bool coverOpen;
  final bool statusSupported;
  final String? detail;
}

/// Profil printer tersimpan di SQLite lokal (TIDAK berisi credential atau token).
class PrinterProfile {
  const PrinterProfile({
    required this.id,
    required this.name,
    required this.vendorPreset,
    required this.connectionType,
    required this.deviceAddress,
    this.deviceLabel,
    this.usbVendorId,
    this.usbProductId,
    required this.paperWidth,
    required this.charsPerLine,
    this.feedLines = 3,
    this.densityLevel = 1,
    required this.capabilities,
    this.isActive = false,
    this.lastConnectionStatus = PrinterConnectionStatus.disconnected,
    this.lastConnectedAt,
    this.lastError,
    required this.createdAt,
    required this.updatedAt,
  });

  factory PrinterProfile.fromDb(Map<String, Object?> row) {
    final preset = PrinterVendorPreset.fromCode(row['vendor_preset']?.toString());
    final baseCaps = PrinterCapabilities.forPreset(preset);
    final paperWidth = PaperWidthMm.fromMillimeters((row['paper_width_mm'] as num?)?.toInt());
    final cols = (row['chars_per_line'] as num?)?.toInt() ?? paperWidth.defaultCharsPerLine;

    return PrinterProfile(
      id: row['id'].toString(),
      name: row['name'].toString(),
      vendorPreset: preset,
      connectionType: PrinterConnectionType.fromCode(row['connection_type']?.toString()),
      deviceAddress: row['device_address'].toString(),
      deviceLabel: row['device_label']?.toString(),
      usbVendorId: (row['usb_vendor_id'] as num?)?.toInt(),
      usbProductId: (row['usb_product_id'] as num?)?.toInt(),
      paperWidth: paperWidth,
      charsPerLine: cols.clamp(24, 64),
      feedLines: ((row['feed_lines'] as num?)?.toInt() ?? 3).clamp(0, 10),
      densityLevel: ((row['density_level'] as num?)?.toInt() ?? 1).clamp(0, 3),
      capabilities: baseCaps.copyWith(
        supportsCut: (row['supports_cut'] as num?)?.toInt() == 1,
        supportsStatusQuery: (row['supports_status_query'] as num?)?.toInt() == 1,
      ),
      isActive: (row['is_active'] as num?)?.toInt() == 1,
      lastConnectionStatus: PrinterConnectionStatus.fromCode(
        row['last_connection_status']?.toString(),
      ),
      lastConnectedAt: row['last_connected_at']?.toString(),
      lastError: row['last_error']?.toString(),
      createdAt: row['created_at'].toString(),
      updatedAt: row['updated_at'].toString(),
    );
  }

  final String id;
  final String name;
  final PrinterVendorPreset vendorPreset;
  final PrinterConnectionType connectionType;
  final String deviceAddress;
  final String? deviceLabel;
  final int? usbVendorId;
  final int? usbProductId;
  final PaperWidthMm paperWidth;
  final int charsPerLine;
  final int feedLines;
  final int densityLevel;
  final PrinterCapabilities capabilities;
  final bool isActive;
  final PrinterConnectionStatus lastConnectionStatus;
  final String? lastConnectedAt;
  final String? lastError;
  final String createdAt;
  final String updatedAt;

  Map<String, Object?> toDbRow() => {
        'id': id,
        'name': name,
        'vendor_preset': vendorPreset.code,
        'connection_type': connectionType.code,
        'device_address': deviceAddress,
        'device_label': deviceLabel,
        'usb_vendor_id': usbVendorId,
        'usb_product_id': usbProductId,
        'paper_width_mm': paperWidth.millimeters,
        'chars_per_line': charsPerLine,
        'feed_lines': feedLines,
        'density_level': densityLevel,
        'supports_cut': capabilities.supportsCut ? 1 : 0,
        'supports_status_query': capabilities.supportsStatusQuery ? 1 : 0,
        'is_active': isActive ? 1 : 0,
        'last_connection_status': lastConnectionStatus.code,
        'last_connected_at': lastConnectedAt,
        'last_error': lastError,
        'created_at': createdAt,
        'updated_at': updatedAt,
      };

  PrinterProfile copyWith({
    String? name,
    PrinterVendorPreset? vendorPreset,
    String? deviceAddress,
    String? deviceLabel,
    int? usbVendorId,
    int? usbProductId,
    PaperWidthMm? paperWidth,
    int? charsPerLine,
    int? feedLines,
    int? densityLevel,
    PrinterCapabilities? capabilities,
    bool? isActive,
    PrinterConnectionStatus? lastConnectionStatus,
    String? lastConnectedAt,
    String? lastError,
    bool clearLastError = false,
    String? updatedAt,
  }) {
    return PrinterProfile(
      id: id,
      name: name ?? this.name,
      vendorPreset: vendorPreset ?? this.vendorPreset,
      connectionType: connectionType,
      deviceAddress: deviceAddress ?? this.deviceAddress,
      deviceLabel: deviceLabel ?? this.deviceLabel,
      usbVendorId: usbVendorId ?? this.usbVendorId,
      usbProductId: usbProductId ?? this.usbProductId,
      paperWidth: paperWidth ?? this.paperWidth,
      charsPerLine: charsPerLine ?? this.charsPerLine,
      feedLines: feedLines ?? this.feedLines,
      densityLevel: densityLevel ?? this.densityLevel,
      capabilities: capabilities ?? this.capabilities,
      isActive: isActive ?? this.isActive,
      lastConnectionStatus: lastConnectionStatus ?? this.lastConnectionStatus,
      lastConnectedAt: lastConnectedAt ?? this.lastConnectedAt,
      lastError: clearLastError ? null : (lastError ?? this.lastError),
      createdAt: createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }
}

class PrintJob {
  const PrintJob({
    required this.id,
    this.saleId,
    required this.receiptNumber,
    this.printerProfileId,
    required this.printerNameSnapshot,
    required this.connectionType,
    required this.paperWidth,
    required this.status,
    required this.attemptCount,
    this.isReprint = false,
    this.isTestPrint = false,
    this.errorCode,
    this.errorMessage,
    required this.createdAt,
    required this.updatedAt,
    this.completedAt,
  });

  factory PrintJob.fromDb(Map<String, Object?> row) => PrintJob(
        id: row['id'].toString(),
        saleId: row['sale_id']?.toString(),
        receiptNumber: row['receipt_number'].toString(),
        printerProfileId: row['printer_profile_id']?.toString(),
        printerNameSnapshot: row['printer_name_snapshot'].toString(),
        connectionType: PrinterConnectionType.fromCode(row['connection_type']?.toString()),
        paperWidth: PaperWidthMm.fromMillimeters((row['paper_width_mm'] as num?)?.toInt()),
        status: PrintJobStatus.fromCode(row['status']?.toString()),
        attemptCount: (row['attempt_count'] as num?)?.toInt() ?? 1,
        isReprint: (row['is_reprint'] as num?)?.toInt() == 1,
        isTestPrint: (row['is_test_print'] as num?)?.toInt() == 1,
        errorCode: row['error_code']?.toString(),
        errorMessage: row['error_message']?.toString(),
        createdAt: row['created_at'].toString(),
        updatedAt: row['updated_at'].toString(),
        completedAt: row['completed_at']?.toString(),
      );

  final String id;
  final String? saleId;
  final String receiptNumber;
  final String? printerProfileId;
  final String printerNameSnapshot;
  final PrinterConnectionType connectionType;
  final PaperWidthMm paperWidth;
  final PrintJobStatus status;
  final int attemptCount;
  final bool isReprint;
  final bool isTestPrint;
  final String? errorCode;
  final String? errorMessage;
  final String createdAt;
  final String updatedAt;
  final String? completedAt;

  Map<String, Object?> toDbRow() => {
        'id': id,
        'sale_id': saleId,
        'receipt_number': receiptNumber,
        'printer_profile_id': printerProfileId,
        'printer_name_snapshot': printerNameSnapshot,
        'connection_type': connectionType.code,
        'paper_width_mm': paperWidth.millimeters,
        'status': status.code,
        'attempt_count': attemptCount,
        'is_reprint': isReprint ? 1 : 0,
        'is_test_print': isTestPrint ? 1 : 0,
        'error_code': errorCode,
        'error_message': errorMessage,
        'created_at': createdAt,
        'updated_at': updatedAt,
        'completed_at': completedAt,
      };
}

class PrintJobResult {
  const PrintJobResult({
    required this.job,
    required this.bytesSent,
  });

  final PrintJob job;
  final int bytesSent;

  bool get isSuccess => job.status == PrintJobStatus.success;
  bool get isUnknown => job.status == PrintJobStatus.unknown;
  bool get isFailed => job.status == PrintJobStatus.failed;
}
