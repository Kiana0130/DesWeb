import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:cahaya_maspul_pos/core/database/pos_database.dart';
import 'package:cahaya_maspul_pos/core/errors/api_exception.dart';
import 'package:cahaya_maspul_pos/core/network/connectivity_service.dart';
import 'package:cahaya_maspul_pos/core/network/pos_api_client.dart';
import 'package:cahaya_maspul_pos/core/storage/secure_storage_service.dart';
import 'package:cahaya_maspul_pos/core/utils/decimal_qty.dart';
import 'package:cahaya_maspul_pos/core/utils/idempotency.dart';
import 'package:cahaya_maspul_pos/features/auth/data/auth_repository.dart';
import 'package:cahaya_maspul_pos/features/auth/presentation/auth_controller.dart';
import 'package:cahaya_maspul_pos/features/cart/data/cart_repository.dart';
import 'package:cahaya_maspul_pos/features/cart/presentation/cart_controller.dart';
import 'package:cahaya_maspul_pos/features/catalog/data/catalog_repository.dart';
import 'package:cahaya_maspul_pos/features/checkout/data/checkout_repository.dart';
import 'package:cahaya_maspul_pos/features/checkout/domain/checkout_models.dart';
import 'package:cahaya_maspul_pos/features/checkout/presentation/checkout_controller.dart';
import 'package:cahaya_maspul_pos/features/device/data/device_identity_service.dart';
import 'package:cahaya_maspul_pos/features/history/data/sales_history_repository.dart';
import 'package:cahaya_maspul_pos/features/printer/data/bluetooth_printer_driver.dart';
import 'package:cahaya_maspul_pos/features/printer/data/printer_repository.dart';
import 'package:cahaya_maspul_pos/features/printer/data/usb_wired_printer_driver.dart';
import 'package:cahaya_maspul_pos/features/printer/domain/printer_models.dart';
import 'package:cahaya_maspul_pos/features/printer/presentation/printer_controller.dart';
import 'package:cahaya_maspul_pos/features/receipt/data/receipt_repository.dart';
import 'package:cahaya_maspul_pos/features/sync/data/catalog_sync_repository.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _FaultableBtTransport implements BluetoothPrinterTransport {
  bool failMidPrint = false;
  bool connected = false;
  int chunks = 0;

  @override
  Future<bool> requestPermissions() async => true;

  @override
  Future<List<PrinterDevice>> scanAndBondedDevices() async => const [];

  @override
  Future<void> connect(String macAddress, {required int timeoutMs}) async => connected = true;

  @override
  Future<void> disconnect() async => connected = false;

  @override
  Future<bool> isConnected() async => connected;

  @override
  Future<int> writeChunk(Uint8List bytes, {required int timeoutMs}) async {
    chunks++;
    if (failMidPrint && chunks > 1) {
      connected = false;
      throw const PrinterException(
        failureCode: PrinterFailureCode.bluetoothDisconnected,
        message: 'AccessGO BT dropped mid-print',
        isUncertainOutcome: true,
      );
    }
    return bytes.length;
  }
}

class _FaultableUsbTransport implements UsbWiredPrinterTransport {
  bool paperOut = false;
  bool open = false;

  @override
  Future<List<PrinterDevice>> listAttachedUsbDevices() async => const [];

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
  Future<PrinterHardwareStatus> queryPrinterStatus() async => PrinterHardwareStatus(
        online: !paperOut,
        paperOut: paperOut,
        statusSupported: true,
      );

  @override
  Future<int> bulkWrite(Uint8List bytes, {required int timeoutMs}) async => bytes.length;
}

class _SimulatedPosClient {
  _SimulatedPosClient({
    required this.index,
    required this.username,
    required this.db,
    required this.storage,
    required this.connectivity,
    required this.apiClient,
    required this.deviceIdentity,
    required this.auth,
    required this.syncRepo,
    required this.catalogRepo,
    required this.cart,
    required this.checkout,
    required this.receiptRepo,
    required this.historyRepo,
    required this.printerCtrl,
    required this.btTransport,
    required this.usbTransport,
  });

  final int index;
  final String username;
  final PosDatabase db;
  final InMemorySecureStorage storage;
  final ConnectivityService connectivity;
  final PosApiClient apiClient;
  final DeviceIdentityService deviceIdentity;
  final AuthController auth;
  final CatalogSyncRepository syncRepo;
  final CatalogRepository catalogRepo;
  final CartController cart;
  final CheckoutController checkout;
  final ReceiptRepository receiptRepo;
  final SalesHistoryRepository historyRepo;
  final PrinterController printerCtrl;
  final _FaultableBtTransport btTransport;
  final _FaultableUsbTransport usbTransport;

  String? deviceId;
  String? deviceUuid;

  Future<void> dispose() async {
    auth.dispose();
    connectivity.dispose();
    apiClient.dispose();
    await db.close();
  }
}

Future<_SimulatedPosClient> _createPosClient({
  required int index,
  required String username,
  required String baseUrl,
  required Directory tmpRoot,
}) async {
  // Gunakan file SQLite terpisah per perangkat agar benar-benar terisolasi 5 DB lokal
  final dbPath = '${tmpRoot.path}/pos_device_$index.db';
  final db = PosDatabase(
    databasePathOverride: dbPath,
    databaseFactoryOverride: databaseFactoryFfi,
  );
  final storage = InMemorySecureStorage();
  final connectivity = ConnectivityService(initialOnline: true);
  final apiClient = PosApiClient(baseUrl: baseUrl, secureStorage: storage);
  final deviceIdentity = DeviceIdentityService(secureStorage: storage);
  final authRepo = AuthRepository(
    apiClient: apiClient,
    secureStorage: storage,
    deviceIdentity: deviceIdentity,
  );
  final auth = AuthController(
    authRepository: authRepo,
    deviceIdentity: deviceIdentity,
    secureStorage: storage,
    apiClient: apiClient,
    pendingPollInterval: const Duration(hours: 1),
  );
  final syncRepo = CatalogSyncRepository(apiClient: apiClient, database: db);
  final catalogRepo = CatalogRepository(database: db, apiClient: apiClient);
  final cart = CartController(cartRepository: CartRepository(database: db, apiClient: apiClient));
  final checkout = CheckoutController(
    checkoutRepository: CheckoutRepository(database: db, apiClient: apiClient),
    cartController: cart,
    connectivity: connectivity,
  );
  final receiptRepo = ReceiptRepository(apiClient: apiClient);
  final historyRepo = SalesHistoryRepository(apiClient: apiClient);
  final btTransport = _FaultableBtTransport();
  final usbTransport = _FaultableUsbTransport();
  final printerCtrl = PrinterController(
    repository: PrinterRepository(database: db),
    bluetoothDriver: AccessGoBluetoothDriver(transport: btTransport),
    usbDriver: EpposUsbWiredDriver(transport: usbTransport),
  );
  await printerCtrl.initialize();

  return _SimulatedPosClient(
    index: index,
    username: username,
    db: db,
    storage: storage,
    connectivity: connectivity,
    apiClient: apiClient,
    deviceIdentity: deviceIdentity,
    auth: auth,
    syncRepo: syncRepo,
    catalogRepo: catalogRepo,
    cart: cart,
    checkout: checkout,
    receiptRepo: receiptRepo,
    historyRepo: historyRepo,
    printerCtrl: printerCtrl,
    btTransport: btTransport,
    usbTransport: usbTransport,
  );
}

void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  group('Fase 5 — Five-Device Concurrency, Quota, Revoke & Printer Failure Safety (Real NestJS + PG16)', () {
    late Process harnessProcess;
    late String baseUrl;
    late String ownerToken;
    late Directory tmpDir;

    final httpClient = http.Client();
    const cashierPassword = 'Cashier5DevPassword#2026';

    Future<Map<String, dynamic>> ownerRequest(
      String method,
      String path, {
      Map<String, dynamic>? body,
      String? idempotencyKey,
      int expectedStatus = 200,
    }) async {
      final req = http.Request(method, Uri.parse('$baseUrl$path'));
      req.headers['Accept'] = 'application/json';
      req.headers['Authorization'] = 'Bearer $ownerToken';
      if (body != null) {
        req.headers['Content-Type'] = 'application/json';
        req.body = jsonEncode(body);
      }
      if (idempotencyKey != null) {
        req.headers['Idempotency-Key'] = idempotencyKey;
      }
      final streamed = await httpClient.send(req);
      final res = await http.Response.fromStream(streamed);
      expect(
        res.statusCode,
        expectedStatus,
        reason: 'Owner $method $path -> ${res.statusCode}: ${res.body}',
      );
      return jsonDecode(res.body) as Map<String, dynamic>;
    }

    setUpAll(() async {
      tmpDir = await Directory.systemTemp.createTemp('cm_pos_5dev_');
      final harnessScript = File('test/integration/real_backend_harness.mjs').absolute.path;
      harnessProcess = await Process.start('node', [harnessScript]);
      final stderrBuf = StringBuffer();
      harnessProcess.stderr.transform(utf8.decoder).listen(stderrBuf.write);

      final readyLine = await harnessProcess.stdout
          .transform(utf8.decoder)
          .transform(const LineSplitter())
          .firstWhere((l) => l.trim().startsWith('{'))
          .timeout(
            const Duration(seconds: 35),
            onTimeout: () => throw TimeoutException('Harness timeout:\n$stderrBuf'),
          );

      final ready = jsonDecode(readyLine) as Map<String, dynamic>;
      baseUrl = ready['baseUrl'] as String;

      final loginRes = await httpClient.post(
        Uri.parse('$baseUrl/auth/login'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'username': ready['ownerUsername'],
          'password': ready['ownerPassword'],
          'clientType': 'WEB_ADMIN',
        }),
      );
      expect(loginRes.statusCode, 200);
      ownerToken = (jsonDecode(loginRes.body) as Map<String, dynamic>)['data']['accessToken'] as String;

      // Buat 6 akun kasir individual (5 untuk kuota aktif + 1 untuk uji batas kuota ke-6)
      for (var i = 1; i <= 6; i++) {
        await ownerRequest(
          'POST',
          '/users',
          body: {
            'username': 'kasir_dev_$i',
            'fullName': 'Kasir Perangkat $i',
            'password': cashierPassword,
          },
          expectedStatus: 201,
        );
      }
    });

    tearDownAll(() async {
      httpClient.close();
      harnessProcess.kill(ProcessSignal.sigterm);
      await harnessProcess.exitCode.timeout(const Duration(seconds: 10), onTimeout: () => -1);
      if (tmpDir.existsSync()) {
        await tmpDir.delete(recursive: true);
      }
    });

    test('verifies 5 active devices, 6th-device quota limit, last-stock race, printer failure safety, and revoke isolation', () async {
      // Seed 2 produk: 1 produk stok sangat terbatas (tepat 1 unit!) dan 1 produk stok banyak (50 unit)
      final catRes = await ownerRequest(
        'POST',
        '/categories',
        body: {'name': 'Sembako Uji 5 HP', 'slug': 'sembako-uji-5-hp'},
        expectedStatus: 201,
      );
      final categoryId = catRes['data']['id'] as String;

      final scarceProd = await ownerRequest(
        'POST',
        '/products',
        body: {
          'sku': 'SCARCE-01',
          'name': 'Minyak Promo Stok Terakhir',
          'slug': 'minyak-promo-stok-terakhir',
          'categoryId': categoryId,
          'stockMode': 'SHARED',
          'stockPools': [
            {'name': 'Pool Promo', 'baseUnit': 'btl', 'minStockQty': '0.000', 'targetStockQty': '10.000'},
          ],
          'units': [
            {
              'stockPoolIndex': 0,
              'name': 'Botol',
              'unitSymbol': 'btl',
              'deductionQty': '1.000',
              'sellPrice': 18000,
              'isDefaultWebUnit': true,
            },
          ],
        },
        expectedStatus: 201,
      );
      final scarcePoolId = scarceProd['data']['stockPools'][0]['id'] as String;
      final scarceUnitId = scarceProd['data']['units'][0]['id'] as String;

      final ampleProd = await ownerRequest(
        'POST',
        '/products',
        body: {
          'sku': 'AMPLE-01',
          'name': 'Gula Pasir 1kg',
          'slug': 'gula-pasir-1kg',
          'categoryId': categoryId,
          'stockMode': 'SHARED',
          'stockPools': [
            {'name': 'Pool Gula', 'baseUnit': 'pck', 'minStockQty': '2.000', 'targetStockQty': '50.000'},
          ],
          'units': [
            {
              'stockPoolIndex': 0,
              'name': 'Pack',
              'unitSymbol': 'pck',
              'deductionQty': '1.000',
              'sellPrice': 17000,
              'isDefaultWebUnit': true,
            },
          ],
        },
        expectedStatus: 201,
      );
      final amplePoolId = ampleProd['data']['stockPools'][0]['id'] as String;
      final ampleUnitId = ampleProd['data']['units'][0]['id'] as String;

      // Stok awal: scarce = TEPAT 1.000 botol; ample = 50.000 pack
      await ownerRequest(
        'POST',
        '/inventory/opening-balance',
        idempotencyKey: IdempotencyHelper.generateUuidV4(),
        body: {'stockPoolId': scarcePoolId, 'qty': '1.000', 'unitCost': '14000.0000'},
        expectedStatus: 201,
      );
      await ownerRequest(
        'POST',
        '/inventory/opening-balance',
        idempotencyKey: IdempotencyHelper.generateUuidV4(),
        body: {'stockPoolId': amplePoolId, 'qty': '50.000', 'unitCost': '13000.0000'},
        expectedStatus: 201,
      );

      // 1. Inisialisasi 5 perangkat POS terpisah (5 UUID v4 + 5 SQLite + 5 Keystore)
      final clients = <_SimulatedPosClient>[];
      for (var i = 1; i <= 5; i++) {
        clients.add(
          await _createPosClient(
            index: i,
            username: 'kasir_dev_$i',
            baseUrl: baseUrl,
            tmpRoot: tmpDir,
          ),
        );
      }
      final sixthClient = await _createPosClient(
        index: 6,
        username: 'kasir_dev_6',
        baseUrl: baseUrl,
        tmpRoot: tmpDir,
      );
      addTearDown(() async {
        for (final c in clients) {
          await c.dispose();
        }
        await sixthClient.dispose();
      });

      // Verifikasi seluruh 5 UUID unik & valid UUID v4
      final uuids = <String>{};
      for (final c in clients) {
        final ok = await c.auth.login(
          username: c.username,
          password: cashierPassword,
          customDeviceName: 'HP Kasir ${c.index}',
        );
        expect(ok, isTrue);
        expect(c.auth.state, AuthFlowState.pendingApproval);
        c.deviceId = c.auth.session!.device!.id;
        c.deviceUuid = c.auth.session!.device!.deviceIdentifier;
        expect(IdempotencyHelper.isValidUuidV4(c.deviceUuid), isTrue);
        uuids.add(c.deviceUuid!);

        // Owner aktivasi perangkat
        await ownerRequest('POST', '/devices/${c.deviceId}/activate', expectedStatus: 200);
        // Upgrade sesi POS_PENDING -> POS_ACTIVE
        expect(await c.auth.checkEnrollmentAndUpgrade(), isTrue);
        expect(c.auth.state, AuthFlowState.active);
      }
      expect(uuids.length, 5, reason: 'Each of the 5 POS devices MUST have a unique UUID v4');

      // 2. Uji kuota 5 perangkat aktif: perangkat ke-6 HARUS ditolak 409 DEVICE_LIMIT_REACHED!
      expect(
        await sixthClient.auth.login(
          username: sixthClient.username,
          password: cashierPassword,
          customDeviceName: 'HP Kasir Ke-6',
        ),
        isTrue,
      );
      final sixthDeviceId = sixthClient.auth.session!.device!.id;
      final limitRes = await ownerRequest(
        'POST',
        '/devices/$sixthDeviceId/activate',
        expectedStatus: 409,
      );
      expect(limitRes['error']['code'], 'DEVICE_LIMIT_REACHED');

      // 3. Seluruh 5 perangkat melakukan full sync + delta sync + refresh token rotation independen
      await Future.wait(clients.map((c) => c.syncRepo.syncCatalog()));

      await Future<void>.delayed(const Duration(milliseconds: 40));
      await ownerRequest(
        'PATCH',
        '/product-units/$ampleUnitId',
        body: {'sellPrice': 17500, 'reason': 'Penyesuaian harga uji 5 HP'},
        expectedStatus: 200,
      );

      final deltaResults = await Future.wait(clients.map((c) => c.syncRepo.syncCatalog()));
      for (final d in deltaResults) {
        expect(d.isDelta, isTrue);
      }

      // Rotasi refresh token paralel di semua 5 perangkat -> tidak ada token tertukar!
      await Future.wait(clients.map((c) => c.apiClient.refreshTokensSingleFlight()));
      final meTokens = await Future.wait(
        clients.map((c) => c.apiClient.get('/auth/me')),
      );
      for (var i = 0; i < 5; i++) {
        final data = meTokens[i].data as Map<String, dynamic>;
        expect(data['user']['username'], 'kasir_dev_${i + 1}');
        expect(data['device']['deviceIdentifier'], clients[i].deviceUuid);
      }

      // 4. SKENARIO KRITIS: 5 HP melakukan checkout bersamaan untuk STOK TERAKHIR (1.000 botol)
      for (final c in clients) {
        await c.cart.addOrIncrementItem(
          productUnitId: scarceUnitId,
          productId: scarceProd['data']['id'] as String,
          productName: 'Minyak Promo Stok Terakhir',
          unitName: 'Botol',
          unitSymbol: 'btl',
          qty: DecimalQty.one,
          defaultUnitPrice: 18000,
          allowFractionalQty: false,
        );
      }

      final raceResults = await Future.wait(
        clients.map(
          (c) => c.checkout.submitCheckout(
            payments: const [
              CheckoutPaymentInput(method: 'CASH', amount: 18000, tenderedAmount: 20000),
            ],
          ),
        ),
      );

      final winners = raceResults.whereType<CompletedSaleResult>().toList();
      final losers = clients.where((c) => c.checkout.lastCompletedSale == null).toList();

      expect(winners.length, 1, reason: 'Strictly ONE device may win the last-stock race');
      expect(losers.length, 4, reason: 'The other 4 devices MUST fail without negative stock');

      // Verifikasi saldo stok tidak negatif & rekonsiliasi ledger stok PASSED!
      final reconcile = await ownerRequest('POST', '/inventory/reconcile', expectedStatus: 200);
      expect(reconcile['data']['overallStatus'], 'PASSED');
      expect(reconcile['data']['anomalousPools'], 0);

      // 5. Uji keselamatan transaksi saat kedua printer gagal (AccessGO mid-print UNKNOWN + EPPOS paper-out FAILED)
      final device1 = clients[0];
      await device1.cart.clearCart();
      await device1.cart.addOrIncrementItem(
        productUnitId: ampleUnitId,
        productId: ampleProd['data']['id'] as String,
        productName: 'Gula Pasir 1kg',
        unitName: 'Pack',
        unitSymbol: 'pck',
        qty: DecimalQty.one,
        defaultUnitPrice: 17500,
        allowFractionalQty: false,
      );
      final safeSale = await device1.checkout.submitCheckout(
        payments: const [
          CheckoutPaymentInput(method: 'CASH', amount: 17500, tenderedAmount: 20000),
        ],
      );
      expect(safeSale, isNotNull);

      final btProfile = await device1.printerCtrl.savePrinter(
        name: 'AccessGO Oranye',
        vendorPreset: PrinterVendorPreset.accessGoBluetooth,
        connectionType: PrinterConnectionType.bluetooth,
        deviceAddress: '66:22:11:AA:BB:CC',
        paperWidth: PaperWidthMm.mm58,
        makeActive: true,
      );
      final usbProfile = await device1.printerCtrl.savePrinter(
        name: 'EPPOS Kabel',
        vendorPreset: PrinterVendorPreset.epposWired,
        connectionType: PrinterConnectionType.usbWired,
        deviceAddress: '1155:22304:/dev/bus/usb/001/002',
        usbVendorId: 1155,
        usbProductId: 22304,
        paperWidth: PaperWidthMm.mm80,
      );

      final serverReceipt = await device1.receiptRepo.fetchReceipt(safeSale!.saleId);

      // AccessGO putus di tengah cetak -> UNKNOWN
      device1.btTransport.failMidPrint = true;
      final btPrintRes = await device1.printerCtrl.printReceipt(
        receipt: serverReceipt,
        targetProfile: btProfile,
        cashierName: 'Kasir Perangkat 1',
      );
      expect(btPrintRes.isUnknown, isTrue);

      // EPPOS kertas habis -> FAILED
      device1.usbTransport.paperOut = true;
      final usbFailRes = await device1.printerCtrl.printReceipt(
        receipt: serverReceipt,
        targetProfile: usbProfile,
        cashierName: 'Kasir Perangkat 1',
        isReprint: true,
      );
      expect(usbFailRes.isFailed, isTrue);

      // Pastikan transaksi di backend TIDAK berubah & TIDAK terduplikasi!
      final receiptAfterFailures = await device1.receiptRepo.fetchReceipt(safeSale.saleId);
      expect(receiptAfterFailures.sale.status, 'COMPLETED');
      expect(receiptAfterFailures.sale.totalAmount, 17500);

      // Setelah kertas EPPOS diisi ulang -> cetak ulang manual berhasil!
      device1.usbTransport.paperOut = false;
      final reprintSuccess = await device1.printerCtrl.printReceipt(
        receipt: receiptAfterFailures,
        targetProfile: usbProfile,
        cashierName: 'Kasir Perangkat 1',
        isReprint: true,
      );
      expect(reprintSuccess.isSuccess, isTrue);
      expect(reprintSuccess.job.isReprint, isTrue);

      // 6. Device Revoke Isolation: Owner mencabut Perangkat #3 -> #3 langsung 403 DEVICE_REVOKED,
      //    sementara Perangkat #1, #2, #4, #5 tetap aktif normal!
      final device3 = clients[2];
      await ownerRequest('POST', '/devices/${device3.deviceId}/revoke', expectedStatus: 200);

      await expectLater(
        () => device3.historyRepo.fetchSales(),
        throwsA(isA<ApiException>().having((e) => e.isDeviceRevoked, 'isDeviceRevoked', isTrue)),
      );
      expect(device3.auth.state, AuthFlowState.revoked);
      expect(await device3.deviceIdentity.getOrCreateDeviceIdentifier(), device3.deviceUuid);

      // Perangkat #2 & #5 tetap bisa mengakses API & checkout normal!
      for (final idx in [1, 4]) {
        final activeClient = clients[idx];
        await activeClient.cart.clearCart();
        await activeClient.cart.addOrIncrementItem(
          productUnitId: ampleUnitId,
          productId: ampleProd['data']['id'] as String,
          productName: 'Gula Pasir 1kg',
          unitName: 'Pack',
          unitSymbol: 'pck',
          qty: DecimalQty.one,
          defaultUnitPrice: 17500,
          allowFractionalQty: false,
        );
        final okSale = await activeClient.checkout.submitCheckout(
          payments: const [
            CheckoutPaymentInput(method: 'QRIS_MANUAL', amount: 17500, externalReference: 'QRIS-OK'),
          ],
        );
        expect(okSale, isNotNull);
        expect(okSale!.status, 'COMPLETED');
      }
    });
  });
}
