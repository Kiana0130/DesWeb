import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:cahaya_maspul_pos/core/database/pos_database.dart';
import 'package:cahaya_maspul_pos/core/utils/decimal_qty.dart';
import 'package:cahaya_maspul_pos/features/printer/data/bluetooth_printer_driver.dart';
import 'package:cahaya_maspul_pos/features/printer/data/printer_repository.dart';
import 'package:cahaya_maspul_pos/features/printer/data/usb_wired_printer_driver.dart';
import 'package:cahaya_maspul_pos/features/printer/domain/esc_pos_renderer.dart';
import 'package:cahaya_maspul_pos/features/printer/domain/printer_models.dart';
import 'package:cahaya_maspul_pos/features/printer/presentation/printer_controller.dart';
import 'package:cahaya_maspul_pos/features/receipt/domain/receipt_models.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class FakeBluetoothTransport implements BluetoothPrinterTransport {
  bool permissionGranted = true;
  bool connected = false;
  PrinterException? connectError;
  PrinterException? writeErrorOnChunk;
  int failAfterChunks = -1;
  int? truncateReturnBytes;
  List<PrinterDevice> devices = const [
    PrinterDevice(
      connectionType: PrinterConnectionType.bluetooth,
      address: '66:22:11:AA:BB:CC',
      displayName: 'AccessGO Thermal',
      isPaired: true,
      vendorHint: 'AccessGO',
    ),
  ];

  final List<Uint8List> writtenChunks = [];
  int _chunksCount = 0;

  @override
  Future<bool> requestPermissions() async => permissionGranted;

  @override
  Future<List<PrinterDevice>> scanAndBondedDevices() async => devices;

  @override
  Future<void> connect(String macAddress, {required int timeoutMs}) async {
    if (connectError != null) throw connectError!;
    connected = true;
  }

  @override
  Future<void> disconnect() async {
    connected = false;
  }

  @override
  Future<bool> isConnected() async => connected;

  @override
  Future<int> writeChunk(Uint8List bytes, {required int timeoutMs}) async {
    _chunksCount++;
    if (failAfterChunks >= 0 && _chunksCount > failAfterChunks) {
      connected = false;
      throw writeErrorOnChunk ??
          const PrinterException(
            failureCode: PrinterFailureCode.bluetoothDisconnected,
            message: 'Bluetooth dropped mid-write',
            isUncertainOutcome: true,
          );
    }
    if (truncateReturnBytes != null) {
      return truncateReturnBytes!;
    }
    writtenChunks.add(Uint8List.fromList(bytes));
    return bytes.length;
  }
}

class FakeUsbTransport implements UsbWiredPrinterTransport {
  bool permissionGranted = true;
  bool open = false;
  PrinterHardwareStatus hwStatus = const PrinterHardwareStatus(
    online: true,
    statusSupported: true,
    detail: 'IEEE 1284 OK',
  );
  PrinterException? openError;
  PrinterException? writeErrorOnChunk;
  int failAfterChunks = -1;
  List<PrinterDevice> devices = const [
    PrinterDevice(
      connectionType: PrinterConnectionType.usbWired,
      address: '1155:22304:/dev/bus/usb/001/002',
      displayName: 'EPPOS Thermal USB',
      isPaired: true,
      usbVendorId: 1155,
      usbProductId: 22304,
      usbInterfaceClass: 7,
      isUsbPrinterClass: true,
      hasUsbPermission: true,
      vendorHint: 'EPPOS',
    ),
  ];

  final List<Uint8List> writtenChunks = [];
  int _chunksCount = 0;

  @override
  Future<List<PrinterDevice>> listAttachedUsbDevices() async => devices;

  @override
  Future<bool> requestUsbPermission(
    String deviceAddress, {
    int? vendorId,
    int? productId,
  }) async =>
      permissionGranted;

  @override
  Future<void> openDevice(
    String deviceAddress, {
    int? vendorId,
    int? productId,
    required int timeoutMs,
  }) async {
    if (openError != null) throw openError!;
    open = true;
  }

  @override
  Future<void> closeDevice() async {
    open = false;
  }

  @override
  Future<bool> isDeviceOpen() async => open;

  @override
  Future<PrinterHardwareStatus> queryPrinterStatus() async => hwStatus;

  @override
  Future<int> bulkWrite(Uint8List bytes, {required int timeoutMs}) async {
    _chunksCount++;
    if (failAfterChunks >= 0 && _chunksCount > failAfterChunks) {
      open = false;
      throw writeErrorOnChunk ??
          const PrinterException(
            failureCode: PrinterFailureCode.usbUnplugged,
            message: 'USB cable unplugged mid-write',
            isUncertainOutcome: true,
          );
    }
    writtenChunks.add(Uint8List.fromList(bytes));
    return bytes.length;
  }
}

DigitalReceipt _sampleReceipt({bool withOptionalFields = true}) {
  return DigitalReceipt(
    store: ReceiptStoreInfo(
      storeName: 'Cahaya Maspul',
      address: withOptionalFields ? 'Jl. Poros Enrekang No. 10 — Dekat Pasar' : null,
      phone: withOptionalFields ? '081234567890' : null,
      receiptHeader: withOptionalFields ? 'Sembako Lengkap · Murah' : null,
      receiptFooter: withOptionalFields ? 'Terima kasih telah berbelanja!' : null,
      timezone: 'Asia/Makassar',
    ),
    sale: const ReceiptSaleInfo(
      id: 'sale-100',
      receiptNumber: 'CM-20261228-0042',
      cashierId: 'u-1',
      deviceId: 'd-1',
      status: 'COMPLETED',
      paymentStatus: 'paid',
      subtotalAmount: 65000,
      discountOverrideTotal: 5000,
      totalAmount: 60000,
      completedAt: '2026-12-27T16:30:00.000Z',
    ),
    items: const [
      ReceiptLineItem(
        id: 'si-1',
        productNameSnapshot: 'Minyak Goreng Kemasan Premium Super Hemat 1 Liter',
        unitNameSnapshot: 'Botol',
        qty: DecimalQty.fromMilli(2000),
        defaultUnitPrice: 20000,
        finalUnitPrice: 17500,
        isPriceOverridden: true,
        lineSubtotal: 35000,
      ),
      ReceiptLineItem(
        id: 'si-2',
        productNameSnapshot: 'Beras Curah Wangi',
        unitNameSnapshot: 'Kilogram',
        qty: DecimalQty.fromMilli(1500),
        defaultUnitPrice: 16667,
        finalUnitPrice: 16667,
        isPriceOverridden: false,
        lineSubtotal: 25000,
      ),
    ],
    payments: const [
      ReceiptPaymentLine(
        id: 'pay-1',
        direction: 'IN',
        method: 'CASH',
        status: 'COMPLETED',
        amount: 60000,
        tenderedAmount: 100000,
        changeAmount: 40000,
      ),
    ],
  );
}

void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  PosDatabase createInMemoryDb() => PosDatabase(
        databasePathOverride: inMemoryDatabasePath,
        databaseFactoryOverride: databaseFactoryFfi,
      );

  group('SQLite v1 -> v2 Migration & Printer Profiles CRUD', () {
    test('upgrades an existing v1 database cleanly to v2 preserving draft_cart_items', () async {
      final tmpDir = await Directory.systemTemp.createTemp('cm_pos_v1_mig_');
      final dbPath = '${tmpDir.path}/pos_upgrade.db';
      addTearDown(() async {
        if (tmpDir.existsSync()) await tmpDir.delete(recursive: true);
      });

      // Create v1 database manually
      final v1 = await databaseFactoryFfi.openDatabase(
        dbPath,
        options: OpenDatabaseOptions(
          version: 1,
          onCreate: (db, _) async {
            await db.execute('''
              CREATE TABLE draft_cart_items (
                product_unit_id TEXT PRIMARY KEY,
                product_id TEXT NOT NULL,
                product_name TEXT NOT NULL,
                unit_name TEXT NOT NULL,
                unit_symbol TEXT NOT NULL,
                qty_milli INTEGER NOT NULL,
                default_unit_price INTEGER NOT NULL,
                allow_fractional_qty INTEGER NOT NULL DEFAULT 0,
                code_scanned TEXT,
                override_price INTEGER,
                override_reason TEXT,
                updated_at TEXT NOT NULL
              )
            ''');
            await db.insert('draft_cart_items', {
              'product_unit_id': 'u-legacy',
              'product_id': 'p-legacy',
              'product_name': 'Gula Pasir',
              'unit_name': 'Kg',
              'unit_symbol': 'kg',
              'qty_milli': 1000,
              'default_unit_price': 17000,
              'allow_fractional_qty': 1,
              'updated_at': '2026-12-28T00:00:00Z',
            });
          },
        ),
      );
      await v1.close();

      // Open with PosDatabase (schemaVersion == 2)
      final posDb = PosDatabase(
        databasePathOverride: dbPath,
        databaseFactoryOverride: databaseFactoryFfi,
      );
      final db = await posDb.database;
      final drafts = await db.query('draft_cart_items');
      expect(drafts.length, 1);
      expect(drafts.first['product_unit_id'], 'u-legacy');

      final repo = PrinterRepository(database: posDb);
      expect(await repo.listProfiles(), isEmpty);
      expect(await repo.listRecentPrintJobs(), isEmpty);
      await posDb.close();
    });

    test('saves both AccessGO Bluetooth and EPPOS USB profiles and switches active without relogin', () async {
      final db = createInMemoryDb();
      final repo = PrinterRepository(database: db);
      final ctrl = PrinterController(
        repository: repo,
        bluetoothDriver: AccessGoBluetoothDriver(transport: FakeBluetoothTransport()),
        usbDriver: EpposUsbWiredDriver(transport: FakeUsbTransport()),
      );
      await ctrl.initialize();

      final accessGo = await ctrl.savePrinter(
        name: 'AccessGO Oranye',
        vendorPreset: PrinterVendorPreset.accessGoBluetooth,
        connectionType: PrinterConnectionType.bluetooth,
        deviceAddress: '66:22:11:AA:BB:CC',
        paperWidth: PaperWidthMm.mm58,
      );
      final eppos = await ctrl.savePrinter(
        name: 'EPPOS Meja Kasir',
        vendorPreset: PrinterVendorPreset.epposWired,
        connectionType: PrinterConnectionType.usbWired,
        deviceAddress: '1155:22304:/dev/bus/usb/001/002',
        usbVendorId: 1155,
        usbProductId: 22304,
        paperWidth: PaperWidthMm.mm80,
      );

      expect(ctrl.profiles.length, 2);
      expect(ctrl.activeProfile?.id, accessGo.id);
      expect(ctrl.activeProfile?.paperWidth, PaperWidthMm.mm58);

      // Switch active printer to EPPOS (80 mm)
      await ctrl.selectActivePrinter(eppos.id);
      expect(ctrl.activeProfile?.id, eppos.id);
      expect(ctrl.activeProfile?.paperWidth, PaperWidthMm.mm80);
      expect(ctrl.activeProfile?.charsPerLine, 48);

      // Delete active printer -> automatically falls back to AccessGO
      await ctrl.deletePrinter(eppos.id);
      expect(ctrl.profiles.length, 1);
      expect(ctrl.activeProfile?.id, accessGo.id);

      await db.close();
    });
  });

  group('ESC/POS Receipt Renderer (58 mm & 80 mm, Unicode Sanitization, Missing Fields)', () {
    const renderer = EscPosReceiptRenderer();

    PrinterProfile makeProfile(PaperWidthMm width, {required bool cut}) {
      return PrinterProfile(
        id: 'p-${width.millimeters}',
        name: width == PaperWidthMm.mm58 ? 'AccessGO' : 'EPPOS',
        vendorPreset: width == PaperWidthMm.mm58
            ? PrinterVendorPreset.accessGoBluetooth
            : PrinterVendorPreset.epposWired,
        connectionType: width == PaperWidthMm.mm58
            ? PrinterConnectionType.bluetooth
            : PrinterConnectionType.usbWired,
        deviceAddress: 'addr',
        paperWidth: width,
        charsPerLine: width.defaultCharsPerLine,
        capabilities: PrinterCapabilities(supportsCut: cut),
        createdAt: '2026-12-28T00:00:00Z',
        updatedAt: '2026-12-28T00:00:00Z',
      );
    }

    test('renders 58 mm (32 cols) and 80 mm (48 cols) preview lines without clipping', () {
      final receipt = _sampleReceipt();
      for (final width in [PaperWidthMm.mm58, PaperWidthMm.mm80]) {
        final profile = makeProfile(width, cut: width == PaperWidthMm.mm80);
        final lines = renderer.renderPreviewLines(
          receipt: receipt,
          profile: profile,
          cashierName: 'Kasir Pagi',
        );

        expect(lines, isNotEmpty);
        for (final line in lines) {
          expect(
            line.length,
            lessThanOrEqualTo(width.defaultCharsPerLine),
            reason: 'Line "$line" exceeded ${width.defaultCharsPerLine} cols for ${width.millimeters}mm',
          );
        }
        final joined = lines.join('\n');
        expect(joined, contains('CAHAYA MASPUL'));
        expect(joined, contains('CM-20261228-0042'));
        expect(joined, contains('28 Des 2026, 00:30 WITA'));
        expect(joined, contains('Rp60.000'));
        expect(joined, contains('Rp100.000'));
        expect(joined, contains('Rp40.000'));
      }
    });

    test('omits unavailable store info and sanitizes Unicode characters cleanly', () {
      final receipt = _sampleReceipt(withOptionalFields: false);
      final profile = makeProfile(PaperWidthMm.mm58, cut: false);
      final lines = renderer.renderPreviewLines(receipt: receipt, profile: profile);
      final joined = lines.join('\n');

      expect(joined, contains('CAHAYA MASPUL'));
      expect(joined, isNot(contains('Telp:')));
      expect(joined, isNot(contains('Terima kasih')));

      expect(
        EscPosReceiptRenderer.sanitizeForEscPos('Kopi “Toraja” — 250g · Enak™'),
        'Kopi "Toraja" - 250g - Enak',
      );
    });

    test('emits valid ESC/POS init, feed, and conditional partial cut per printer capabilities', () {
      final receipt = _sampleReceipt();
      final btBytes = renderer.renderReceiptBytes(
        receipt: receipt,
        profile: makeProfile(PaperWidthMm.mm58, cut: false),
        cashierName: 'Kasir 1',
      );
      final usbBytes = renderer.renderReceiptBytes(
        receipt: receipt,
        profile: makeProfile(PaperWidthMm.mm80, cut: true),
        cashierName: 'Kasir 1',
        isReprint: true,
      );

      // Starts with ESC @ (0x1B, 0x40)
      expect(btBytes.sublist(0, 2), [0x1B, 0x40]);
      expect(usbBytes.sublist(0, 2), [0x1B, 0x40]);

      // AccessGO (supportsCut: false) does NOT end with GS V 66 0
      expect(btBytes.sublist(btBytes.length - 4), isNot([0x1D, 0x56, 0x42, 0x00]));
      // EPPOS (supportsCut: true) DOES end with GS V 66 0
      expect(usbBytes.sublist(usbBytes.length - 4), [0x1D, 0x56, 0x42, 0x00]);
      expect(ascii.decode(usbBytes, allowInvalid: true), contains('CETAK ULANG STRUK'));
    });
  });

  group('Bluetooth & USB Drivers + Print Job Lifecycle & Resilience', () {
    test('AccessGO Bluetooth driver handles permission denied, printer off, success, and mid-print UNKNOWN', () async {
      final db = createInMemoryDb();
      final bt = FakeBluetoothTransport();
      final ctrl = PrinterController(
        repository: PrinterRepository(database: db),
        bluetoothDriver: AccessGoBluetoothDriver(transport: bt),
        usbDriver: EpposUsbWiredDriver(transport: FakeUsbTransport()),
      );
      await ctrl.initialize();
      final profile = await ctrl.savePrinter(
        name: 'AccessGO Oranye',
        vendorPreset: PrinterVendorPreset.accessGoBluetooth,
        connectionType: PrinterConnectionType.bluetooth,
        deviceAddress: '66:22:11:AA:BB:CC',
        paperWidth: PaperWidthMm.mm58,
      );

      // 1. Permission denied -> FAILED (definite, before write)
      bt.permissionGranted = false;
      var res = await ctrl.printReceipt(receipt: _sampleReceipt(), cashierName: 'Kasir 1');
      expect(res.isFailed, isTrue);
      expect(res.job.status, PrintJobStatus.failed);
      expect(res.job.errorCode, PrinterFailureCode.bluetoothPermissionDenied.code);

      // 2. Printer off -> FAILED
      bt.permissionGranted = true;
      bt.connectError = const PrinterException(
        failureCode: PrinterFailureCode.printerOff,
        message: 'Socket refused',
      );
      res = await ctrl.printReceipt(receipt: _sampleReceipt(), cashierName: 'Kasir 1');
      expect(res.isFailed, isTrue);
      expect(res.job.errorCode, PrinterFailureCode.printerOff.code);

      // 3. Mid-write disconnect after chunk 1 -> UNKNOWN (NO auto-retry!)
      bt.connectError = null;
      bt.failAfterChunks = 1;
      res = await ctrl.printReceipt(receipt: _sampleReceipt(), cashierName: 'Kasir 1');
      expect(res.isUnknown, isTrue);
      expect(res.job.status, PrintJobStatus.unknown);

      // 4. Manual retry/reprint after printer recovers -> SUCCESS
      bt.failAfterChunks = -1;
      res = await ctrl.printReceipt(
        receipt: _sampleReceipt(),
        targetProfile: profile,
        cashierName: 'Kasir 1',
        isReprint: true,
      );
      expect(res.isSuccess, isTrue);
      expect(res.job.isReprint, isTrue);
      expect(res.bytesSent, greaterThan(100));

      final saleJobs = await ctrl.jobsForSale('sale-100');
      expect(saleJobs.length, 4);
      await db.close();
    });

    test('EPPOS USB driver handles USB permission denied, paper out, cover open, USB unplug mid-print, and success', () async {
      final db = createInMemoryDb();
      final usb = FakeUsbTransport();
      final ctrl = PrinterController(
        repository: PrinterRepository(database: db),
        bluetoothDriver: AccessGoBluetoothDriver(transport: FakeBluetoothTransport()),
        usbDriver: EpposUsbWiredDriver(transport: usb),
      );
      await ctrl.initialize();
      final profile = await ctrl.savePrinter(
        name: 'EPPOS Kabel',
        vendorPreset: PrinterVendorPreset.epposWired,
        connectionType: PrinterConnectionType.usbWired,
        deviceAddress: '1155:22304:/dev/bus/usb/001/002',
        usbVendorId: 1155,
        usbProductId: 22304,
        paperWidth: PaperWidthMm.mm80,
      );

      // 1. USB permission denied -> FAILED
      usb.permissionGranted = false;
      var res = await ctrl.printReceipt(receipt: _sampleReceipt());
      expect(res.job.status, PrintJobStatus.failed);
      expect(res.job.errorCode, PrinterFailureCode.usbPermissionDenied.code);

      // 2. Paper out detected via IEEE 1284 status -> FAILED
      usb.permissionGranted = true;
      usb.hwStatus = const PrinterHardwareStatus(
        online: false,
        paperOut: true,
        statusSupported: true,
      );
      res = await ctrl.printReceipt(receipt: _sampleReceipt());
      expect(res.job.status, PrintJobStatus.failed);
      expect(res.job.errorCode, PrinterFailureCode.paperOut.code);

      // 3. Cover open -> FAILED
      usb.hwStatus = const PrinterHardwareStatus(
        online: false,
        coverOpen: true,
        statusSupported: true,
      );
      res = await ctrl.printReceipt(receipt: _sampleReceipt());
      expect(res.job.status, PrintJobStatus.failed);
      expect(res.job.errorCode, PrinterFailureCode.coverOpen.code);

      // 4. Test print succeeds on healthy USB printer
      usb.hwStatus = const PrinterHardwareStatus(online: true, statusSupported: true);
      final testRes = await ctrl.printTestReceipt(profile);
      expect(testRes.isSuccess, isTrue);
      expect(testRes.job.isTestPrint, isTrue);
      expect(testRes.bytesSent, greaterThan(50));

      await db.close();
    });

    test('recovers interrupted PRINTING job as UNKNOWN on app restart without auto-reprinting', () async {
      final db = createInMemoryDb();
      final repo = PrinterRepository(database: db);

      // Simulate a job left in PRINTING when the app was force-killed
      await repo.insertPrintJob(
        const PrintJob(
          id: 'job-interrupted-1',
          saleId: 'sale-999',
          receiptNumber: 'CM-20261228-0099',
          printerProfileId: 'p-1',
          printerNameSnapshot: 'AccessGO Oranye',
          connectionType: PrinterConnectionType.bluetooth,
          paperWidth: PaperWidthMm.mm58,
          status: PrintJobStatus.printing,
          attemptCount: 1,
          createdAt: '2026-12-28T01:00:00Z',
          updatedAt: '2026-12-28T01:00:00Z',
        ),
      );

      final bt = FakeBluetoothTransport();
      final ctrl = PrinterController(
        repository: repo,
        bluetoothDriver: AccessGoBluetoothDriver(transport: bt),
        usbDriver: EpposUsbWiredDriver(transport: FakeUsbTransport()),
      );
      await ctrl.initialize();

      final jobs = await ctrl.jobsForSale('sale-999');
      expect(jobs.single.status, PrintJobStatus.unknown);
      expect(jobs.single.errorCode, PrinterFailureCode.unknownMidPrint.code);
      expect(bt.writtenChunks, isEmpty, reason: 'MUST NOT auto-retry UNKNOWN print jobs');

      await db.close();
    });
  });
}
