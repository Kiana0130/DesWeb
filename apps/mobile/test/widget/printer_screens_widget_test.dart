import 'dart:convert';
import 'dart:typed_data';

import 'package:cahaya_maspul_pos/core/database/pos_database.dart';
import 'package:cahaya_maspul_pos/core/network/pos_api_client.dart';
import 'package:cahaya_maspul_pos/core/storage/secure_storage_service.dart';
import 'package:cahaya_maspul_pos/core/theme/app_theme.dart';
import 'package:cahaya_maspul_pos/core/utils/decimal_qty.dart';
import 'package:cahaya_maspul_pos/features/auth/data/auth_repository.dart';
import 'package:cahaya_maspul_pos/features/auth/presentation/auth_controller.dart';
import 'package:cahaya_maspul_pos/features/device/data/device_identity_service.dart';
import 'package:cahaya_maspul_pos/features/printer/data/bluetooth_printer_driver.dart';
import 'package:cahaya_maspul_pos/features/printer/data/printer_repository.dart';
import 'package:cahaya_maspul_pos/features/printer/data/usb_wired_printer_driver.dart';
import 'package:cahaya_maspul_pos/features/printer/domain/printer_models.dart';
import 'package:cahaya_maspul_pos/features/printer/presentation/printer_controller.dart';
import 'package:cahaya_maspul_pos/features/printer/presentation/printer_management_screen.dart';
import 'package:cahaya_maspul_pos/features/receipt/data/receipt_repository.dart';
import 'package:cahaya_maspul_pos/features/receipt/domain/receipt_models.dart';
import 'package:cahaya_maspul_pos/features/receipt/presentation/receipt_screen.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _WidgetFakeBtTransport implements BluetoothPrinterTransport {
  bool shouldFailConnect = false;
  bool connected = false;

  @override
  Future<bool> requestPermissions() async => true;

  @override
  Future<List<PrinterDevice>> scanAndBondedDevices() async => const [
        PrinterDevice(
          connectionType: PrinterConnectionType.bluetooth,
          address: '66:22:11:AA:BB:CC',
          displayName: 'AccessGO Oranye BT',
          isPaired: true,
          vendorHint: 'AccessGO',
        ),
      ];

  @override
  Future<void> connect(String macAddress, {required int timeoutMs}) async {
    if (shouldFailConnect) {
      throw const PrinterException(
        failureCode: PrinterFailureCode.printerOff,
        message: 'AccessGO tidak merespons',
      );
    }
    connected = true;
  }

  @override
  Future<void> disconnect() async => connected = false;

  @override
  Future<bool> isConnected() async => connected;

  @override
  Future<int> writeChunk(Uint8List bytes, {required int timeoutMs}) async => bytes.length;
}

class _WidgetFakeUsbTransport implements UsbWiredPrinterTransport {
  bool open = false;

  @override
  Future<List<PrinterDevice>> listAttachedUsbDevices() async => const [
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

  @override
  Future<bool> requestUsbPermission(String deviceAddress, {int? vendorId, int? productId}) async =>
      true;

  @override
  Future<void> openDevice(
    String deviceAddress, {
    int? vendorId,
    int? productId,
    required int timeoutMs,
  }) async =>
      open = true;

  @override
  Future<void> closeDevice() async => open = false;

  @override
  Future<bool> isDeviceOpen() async => open;

  @override
  Future<PrinterHardwareStatus> queryPrinterStatus() async =>
      const PrinterHardwareStatus(online: true, statusSupported: true);

  @override
  Future<int> bulkWrite(Uint8List bytes, {required int timeoutMs}) async => bytes.length;
}

void main() {
  setUpAll(() {
    TestWidgetsFlutterBinding.ensureInitialized();
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  testWidgets(
    'PrinterManagementScreen supports BT & USB pairing UI, paper width 58/80, active switch, test print, and error display',
    (tester) async {
      tester.view.physicalSize = const Size(1080, 1920);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final db = PosDatabase(
        databasePathOverride: inMemoryDatabasePath,
        databaseFactoryOverride: databaseFactoryFfiNoIsolate,
      );
      final bt = _WidgetFakeBtTransport();
      final usb = _WidgetFakeUsbTransport();
      final printerCtrl = PrinterController(
        repository: PrinterRepository(database: db),
        bluetoothDriver: AccessGoBluetoothDriver(transport: bt),
        usbDriver: EpposUsbWiredDriver(transport: usb),
      );
      addTearDown(() async => tester.runAsync(db.close));

      await tester.runAsync(printerCtrl.initialize);

      await tester.pumpWidget(
        ChangeNotifierProvider<PrinterController>.value(
          value: printerCtrl,
          child: MaterialApp(
            theme: buildAppTheme(),
            home: const PrinterManagementScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      Future<void> tapAndSyncDb(Finder finder) async {
        await tester.ensureVisible(finder);
        await tester.tap(finder);
        await tester.pump();
        await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 180)));
        await tester.pumpAndSettle();
      }

      // 1. Add AccessGO Bluetooth printer from discovered list (58 mm)
      await tapAndSyncDb(find.byKey(const Key('add-bluetooth-printer-btn')));

      expect(find.text('AccessGO Oranye BT'), findsOneWidget);
      await tester.tap(find.text('AccessGO Oranye BT'));
      await tester.pump();
      await tapAndSyncDb(find.byKey(const Key('printer-save-btn')));

      expect(printerCtrl.profiles.length, 1);
      expect(find.text('AccessGO Oranye (Bluetooth)'), findsOneWidget);
      expect(find.textContaining('58 mm (32 kol)'), findsOneWidget);

      // 2. Add EPPOS USB printer with 80 mm paper width
      await tapAndSyncDb(find.byKey(const Key('add-usb-printer-btn')));

      expect(find.text('EPPOS Thermal USB'), findsOneWidget);
      await tester.tap(find.text('EPPOS Thermal USB'));
      await tester.pump();
      await tester.tap(find.text('80 mm'));
      await tester.pump();
      await tapAndSyncDb(find.byKey(const Key('printer-save-btn')));

      expect(printerCtrl.profiles.length, 2);
      expect(find.text('EPPOS Kabel (USB OTG)'), findsOneWidget);
      expect(find.textContaining('80 mm (48 kol)'), findsOneWidget);

      // 3. Test print on EPPOS succeeds
      final epposProfile = printerCtrl.profiles.firstWhere(
        (p) => p.connectionType == PrinterConnectionType.usbWired,
      );
      await tapAndSyncDb(find.byKey(Key('test-print-printer-${epposProfile.id}')));

      expect(find.byKey(const Key('printer-status-banner')), findsOneWidget);

      // 4. Test connection failure on AccessGO shows clear error banner
      bt.shouldFailConnect = true;
      final btProfile = printerCtrl.profiles.firstWhere(
        (p) => p.connectionType == PrinterConnectionType.bluetooth,
      );
      await tapAndSyncDb(find.byKey(Key('test-conn-printer-${btProfile.id}')));

      expect(find.byKey(const Key('printer-error-banner')), findsOneWidget);
    },
  );

  testWidgets(
    'ReceiptScreen supports preview, print error handling, quick switch printer, and reprint action',
    (tester) async {
      tester.view.physicalSize = const Size(1080, 1920);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final db = PosDatabase(
        databasePathOverride: inMemoryDatabasePath,
        databaseFactoryOverride: databaseFactoryFfiNoIsolate,
      );
      final bt = _WidgetFakeBtTransport()..shouldFailConnect = true;
      final usb = _WidgetFakeUsbTransport();
      final printerCtrl = PrinterController(
        repository: PrinterRepository(database: db),
        bluetoothDriver: AccessGoBluetoothDriver(transport: bt),
        usbDriver: EpposUsbWiredDriver(transport: usb),
      );

      final storage = InMemorySecureStorage();
      final api = PosApiClient(
        baseUrl: 'http://127.0.0.1:3000/api/v1',
        secureStorage: storage,
        httpClient: MockClient((_) async => http.Response(jsonEncode({'data': {}}), 200)),
      );
      final devId = DeviceIdentityService(secureStorage: storage);
      final authCtrl = AuthController(
        authRepository: AuthRepository(apiClient: api, secureStorage: storage, deviceIdentity: devId),
        deviceIdentity: devId,
        secureStorage: storage,
        apiClient: api,
      );

      addTearDown(() async {
        authCtrl.dispose();
        await tester.runAsync(db.close);
      });

      await tester.runAsync(() async {
        await printerCtrl.initialize();
        await printerCtrl.savePrinter(
          name: 'AccessGO BT',
          vendorPreset: PrinterVendorPreset.accessGoBluetooth,
          connectionType: PrinterConnectionType.bluetooth,
          deviceAddress: '66:22:11:AA:BB:CC',
          paperWidth: PaperWidthMm.mm58,
          makeActive: true,
        );
        await printerCtrl.savePrinter(
          name: 'EPPOS USB',
          vendorPreset: PrinterVendorPreset.epposWired,
          connectionType: PrinterConnectionType.usbWired,
          deviceAddress: '1155:22304:/dev/bus/usb/001/002',
          usbVendorId: 1155,
          usbProductId: 22304,
          paperWidth: PaperWidthMm.mm80,
        );
      });

      const receipt = DigitalReceipt(
        store: ReceiptStoreInfo(
          storeName: 'Cahaya Maspul',
          address: 'Enrekang',
          receiptFooter: 'Terima kasih!',
          timezone: 'Asia/Makassar',
        ),
        sale: ReceiptSaleInfo(
          id: 'sale-w-1',
          receiptNumber: 'CM-20261228-0055',
          cashierId: 'u-1',
          deviceId: 'd-1',
          status: 'COMPLETED',
          paymentStatus: 'paid',
          subtotalAmount: 20000,
          discountOverrideTotal: 0,
          totalAmount: 20000,
          completedAt: '2026-12-27T16:30:00.000Z',
        ),
        items: [
          ReceiptLineItem(
            id: 'si-1',
            productNameSnapshot: 'Minyak 1L',
            unitNameSnapshot: 'Botol',
            qty: DecimalQty.one,
            defaultUnitPrice: 20000,
            finalUnitPrice: 20000,
            isPriceOverridden: false,
            lineSubtotal: 20000,
          ),
        ],
        payments: [
          ReceiptPaymentLine(
            id: 'pay-1',
            direction: 'IN',
            method: 'CASH',
            status: 'COMPLETED',
            amount: 20000,
            tenderedAmount: 50000,
            changeAmount: 30000,
          ),
        ],
      );

      await tester.pumpWidget(
        MultiProvider(
          providers: [
            Provider<ReceiptRepository>.value(value: ReceiptRepository(apiClient: api)),
            ChangeNotifierProvider<AuthController>.value(value: authCtrl),
            ChangeNotifierProvider<PrinterController>.value(value: printerCtrl),
          ],
          child: MaterialApp(
            theme: buildAppTheme(),
            home: const ReceiptScreen(saleId: 'sale-w-1', initialReceipt: receipt),
          ),
        ),
      );
      await tester.pumpAndSettle();

      Future<void> tapAndSync(Finder finder) async {
        await tester.ensureVisible(finder);
        await tester.tap(finder);
        await tester.pump();
        await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 180)));
        await tester.pumpAndSettle();
      }

      // 1. Open Preview dialog
      await tester.ensureVisible(find.byKey(const Key('preview-receipt-btn')));
      await tester.tap(find.byKey(const Key('preview-receipt-btn')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('receipt-preview-text')), findsOneWidget);
      await tester.tap(find.text('Tutup'));
      await tester.pumpAndSettle();

      // 2. Print on offline AccessGO fails safely without losing receipt
      await tapAndSync(find.byKey(const Key('print-receipt-btn')));

      expect(find.byKey(const Key('receipt-print-status-box')), findsOneWidget);
      expect(find.textContaining('FAILED'), findsOneWidget);
      expect(find.textContaining('Transaksi tetap tersimpan aman'), findsOneWidget);

      // 3. Quick switch to EPPOS USB and print -> SUCCESS -> Reprint button appears!
      final eppos = printerCtrl.profiles.firstWhere(
        (p) => p.connectionType == PrinterConnectionType.usbWired,
      );
      await tapAndSync(find.byKey(Key('quick-switch-printer-${eppos.id}')));
      await tapAndSync(find.byKey(const Key('print-receipt-btn')));

      expect(find.textContaining('SUCCESS'), findsOneWidget);
      expect(find.byKey(const Key('reprint-receipt-btn')), findsOneWidget);
    },
  );
}
