import 'dart:async';
import 'dart:convert';
import 'dart:io';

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
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _DropOnceSalesClient extends http.BaseClient {
  _DropOnceSalesClient(this._inner);

  final http.Client _inner;
  bool dropNextSalesResponse = false;

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final res = await _inner.send(request);
    if (dropNextSalesResponse &&
        request.method == 'POST' &&
        request.url.path.endsWith('/pos/sales')) {
      dropNextSalesResponse = false;
      await res.stream.drain<void>();
      throw TimeoutException('Simulated lost checkout response after server commit');
    }
    return res;
  }

  @override
  void close() => _inner.close();
}

void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  group('Fase 5 — Network, App Restart & Real API Server Restart Resilience (NestJS + PG16)', () {
    late Process harnessProcess;
    late Stream<String> harnessLines;
    late String baseUrl;
    late String ownerToken;
    late Directory tmpDir;

    final httpClient = http.Client();
    const cashierUsername = 'kasir_resilience';
    const cashierPassword = 'CashierResilPassword#2026';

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
      expect(res.statusCode, expectedStatus, reason: '${res.statusCode}: ${res.body}');
      return jsonDecode(res.body) as Map<String, dynamic>;
    }

    setUpAll(() async {
      tmpDir = await Directory.systemTemp.createTemp('cm_pos_resil_');
      final harnessScript = File('test/integration/real_backend_harness.mjs').absolute.path;
      harnessProcess = await Process.start('node', [harnessScript]);
      final stderrBuf = StringBuffer();
      harnessProcess.stderr.transform(utf8.decoder).listen(stderrBuf.write);

      harnessLines = harnessProcess.stdout
          .transform(utf8.decoder)
          .transform(const LineSplitter())
          .asBroadcastStream();

      final readyLine = await harnessLines
          .firstWhere((l) => l.trim().startsWith('{'))
          .timeout(
            const Duration(seconds: 35),
            onTimeout: () => throw TimeoutException('Harness startup timeout:\n$stderrBuf'),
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

      await ownerRequest(
        'POST',
        '/users',
        body: {
          'username': cashierUsername,
          'fullName': 'Kasir Ketahanan',
          'password': cashierPassword,
        },
        expectedStatus: 201,
      );
    });

    tearDownAll(() async {
      httpClient.close();
      harnessProcess.kill(ProcessSignal.sigterm);
      await harnessProcess.exitCode.timeout(const Duration(seconds: 10), onTimeout: () => -1);
      if (tmpDir.existsSync()) {
        await tmpDir.delete(recursive: true);
      }
    });

    test('survives offline lock, app restart, lost response + REAL NestJS server restart, expired refresh token, and interrupted print job', () async {
      // Seed product & stock
      final cat = await ownerRequest(
        'POST',
        '/categories',
        body: {'name': 'Ketahanan', 'slug': 'ketahanan'},
        expectedStatus: 201,
      );
      final prod = await ownerRequest(
        'POST',
        '/products',
        body: {
          'sku': 'RESIL-01',
          'name': 'Beras Ketahanan 5kg',
          'slug': 'beras-ketahanan-5kg',
          'categoryId': cat['data']['id'],
          'stockMode': 'SHARED',
          'stockPools': [
            {'name': 'Stok Utama', 'baseUnit': 'sak', 'minStockQty': '1.000', 'targetStockQty': '20.000'},
          ],
          'units': [
            {
              'stockPoolIndex': 0,
              'name': 'Sak 5kg',
              'unitSymbol': 'sak',
              'deductionQty': '1.000',
              'sellPrice': 70000,
              'isDefaultWebUnit': true,
            },
          ],
        },
        expectedStatus: 201,
      );
      final poolId = prod['data']['stockPools'][0]['id'] as String;
      final unitId = prod['data']['units'][0]['id'] as String;

      await ownerRequest(
        'POST',
        '/inventory/opening-balance',
        idempotencyKey: IdempotencyHelper.generateUuidV4(),
        body: {'stockPoolId': poolId, 'qty': '20.000', 'unitCost': '55000.0000'},
        expectedStatus: 201,
      );

      // Persistent SQLite file + Keystore shared across simulated app restarts
      final dbPath = '${tmpDir.path}/resilience_pos.db';
      final storage = InMemorySecureStorage();

      // === Session 1: Login, activate, upgrade ===
      var db1 = PosDatabase(databasePathOverride: dbPath, databaseFactoryOverride: databaseFactoryFfi);
      var conn1 = ConnectivityService(initialOnline: true);
      var dropClient1 = _DropOnceSalesClient(http.Client());
      var api1 = PosApiClient(baseUrl: baseUrl, secureStorage: storage, httpClient: dropClient1);
      var devId1 = DeviceIdentityService(secureStorage: storage);
      var auth1 = AuthController(
        authRepository: AuthRepository(apiClient: api1, secureStorage: storage, deviceIdentity: devId1),
        deviceIdentity: devId1,
        secureStorage: storage,
        apiClient: api1,
        pendingPollInterval: const Duration(hours: 1),
      );

      expect(await auth1.login(username: cashierUsername, password: cashierPassword), isTrue);
      final deviceId = auth1.session!.device!.id;
      await ownerRequest('POST', '/devices/$deviceId/activate', expectedStatus: 200);
      expect(await auth1.checkEnrollmentAndUpgrade(), isTrue);

      var cart1 = CartController(cartRepository: CartRepository(database: db1, apiClient: api1));
      var checkout1 = CheckoutController(
        checkoutRepository: CheckoutRepository(database: db1, apiClient: api1),
        cartController: cart1,
        connectivity: conn1,
      );

      // 1. Wi-Fi terputus -> draft aman di SQLite, checkout final terkunci
      conn1.setOnlineForTest(false);
      expect(conn1.isOffline, isTrue);
      await cart1.addOrIncrementItem(
        productUnitId: unitId,
        productId: prod['data']['id'] as String,
        productName: 'Beras Ketahanan 5kg',
        unitName: 'Sak 5kg',
        unitSymbol: 'sak',
        qty: DecimalQty.one,
        defaultUnitPrice: 70000,
        allowFractionalQty: false,
      );
      expect(
        await checkout1.submitCheckout(
          payments: const [CheckoutPaymentInput(method: 'CASH', amount: 70000, tenderedAmount: 100000)],
        ),
        isNull,
      );
      expect(checkout1.errorMessage, contains('Anda sedang offline'));

      // 2. Kembali online -> checkout dikirim -> server COMMIT -> respons HILANG (timeout)
      conn1.setOnlineForTest(true);
      dropClient1.dropNextSalesResponse = true;
      final lostRes = await checkout1.submitCheckout(
        payments: const [CheckoutPaymentInput(method: 'CASH', amount: 70000, tenderedAmount: 100000)],
      );
      expect(lostRes, isNull);
      expect(checkout1.hasPendingCheckout, isTrue);
      final pendingKey = checkout1.pendingCheckout!.idempotencyKey;

      // Juga simulasikan ada print job tertinggal status PRINTING saat app mati
      final printerRepo1 = PrinterRepository(database: db1);
      await printerRepo1.insertPrintJob(
        const PrintJob(
          id: 'job-crash-1',
          saleId: 'sale-earlier',
          receiptNumber: 'CM-CRASH-01',
          printerNameSnapshot: 'AccessGO Oranye',
          connectionType: PrinterConnectionType.bluetooth,
          paperWidth: PaperWidthMm.mm58,
          status: PrintJobStatus.printing,
          attemptCount: 1,
          createdAt: '2026-12-28T01:00:00Z',
          updatedAt: '2026-12-28T01:00:00Z',
        ),
      );

      // 3. SIMULASI APP DIHENTIKAN + REAL NESTJS SERVER RESTART!
      auth1.dispose();
      conn1.dispose();
      api1.dispose();
      await db1.close();

      final restartedFuture = harnessLines
          .firstWhere((l) => l.contains('"restarted":true'))
          .timeout(const Duration(seconds: 35));
      harnessProcess.stdin.writeln('RESTART');
      final restartedLine = await restartedFuture;
      expect(jsonDecode(restartedLine)['restarted'], isTrue);

      // === Session 2: App restart setelah server API restart ===
      final db2 = PosDatabase(databasePathOverride: dbPath, databaseFactoryOverride: databaseFactoryFfi);
      final conn2 = ConnectivityService(initialOnline: true);
      final api2 = PosApiClient(baseUrl: baseUrl, secureStorage: storage);
      final devId2 = DeviceIdentityService(secureStorage: storage);
      final auth2 = AuthController(
        authRepository: AuthRepository(apiClient: api2, secureStorage: storage, deviceIdentity: devId2),
        deviceIdentity: devId2,
        secureStorage: storage,
        apiClient: api2,
        pendingPollInterval: const Duration(hours: 1),
      );
      final cart2 = CartController(cartRepository: CartRepository(database: db2, apiClient: api2));
      final checkout2 = CheckoutController(
        checkoutRepository: CheckoutRepository(database: db2, apiClient: api2),
        cartController: cart2,
        connectivity: conn2,
      );
      final historyRepo2 = SalesHistoryRepository(apiClient: api2);
      final printerCtrl2 = PrinterController(
        repository: PrinterRepository(database: db2),
        bluetoothDriver: AccessGoBluetoothDriver(),
        usbDriver: EpposUsbWiredDriver(),
      );

      addTearDown(() async {
        auth2.dispose();
        conn2.dispose();
        api2.dispose();
        await db2.close();
      });

      await Future.wait([
        auth2.bootstrap(),
        cart2.loadDraft(),
        checkout2.loadPendingCheckout(),
        printerCtrl2.initialize(),
      ]);

      // Verifikasi job PRINTING pasca-restart dipulihkan menjadi UNKNOWN (tanpa auto-reprint)
      final crashedJobs = await printerCtrl2.jobsForSale('sale-earlier');
      expect(crashedJobs.single.status, PrintJobStatus.unknown);

      // Verifikasi pending checkout masih utuh dengan key identik
      expect(checkout2.hasPendingCheckout, isTrue);
      expect(checkout2.pendingCheckout!.idempotencyKey, pendingKey);

      // 4. Retry pending checkout SETELAH server restart -> backend replay idempotent (0 duplikasi!)
      final recoveredSale = await checkout2.retryPendingCheckout();
      expect(recoveredSale, isNotNull);
      expect(recoveredSale!.idempotentReplayed, isTrue, reason: 'Replay MUST survive NestJS restart via PostgreSQL idempotency_records');
      expect(checkout2.hasPendingCheckout, isFalse);
      expect(cart2.isEmpty, isTrue);

      // Verifikasi total transaksi di PostgreSQL tepat 1 (tidak ada checkout ganda!)
      final history = await historyRepo2.fetchSales();
      expect(history.totalItems, 1);
      expect(history.items.single.id, recoveredSale.saleId);

      // 5. Refresh token invalid/expired -> sesi dibersihkan aman ke login, draft SQLite tetap utuh!
      await cart2.addOrIncrementItem(
        productUnitId: unitId,
        productId: prod['data']['id'] as String,
        productName: 'Beras Ketahanan 5kg',
        unitName: 'Sak 5kg',
        unitSymbol: 'sak',
        qty: DecimalQty.one,
        defaultUnitPrice: 70000,
        allowFractionalQty: false,
      );
      await storage.write(SecureStorageKeys.accessToken, 'invalid-expired-jwt');
      await storage.write(SecureStorageKeys.refreshToken, 'invalid-expired-refresh');

      await expectLater(
        () => historyRepo2.fetchSales(),
        throwsA(isA<ApiException>()),
      );
      expect(auth2.state, AuthFlowState.unauthenticated);
      expect(await storage.read(SecureStorageKeys.accessToken), isNull);
      // Draft lokal di SQLite TIDAK hilang saat sesi berakhir
      expect(cart2.lineCount, 1);
    });
  });
}
