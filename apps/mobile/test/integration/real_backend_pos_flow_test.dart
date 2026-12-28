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
import 'package:cahaya_maspul_pos/features/approval/data/owner_approval_repository.dart';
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
import 'package:cahaya_maspul_pos/features/receipt/data/receipt_repository.dart';
import 'package:cahaya_maspul_pos/features/sync/data/catalog_sync_repository.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// Helper HTTP client yang dapat mensimulasikan timeout respons pada percobaan
/// pertama checkout walaupun server SUDAH menerima dan mengeksekusi permintaan
/// (menguji pemulihan idempotency nyata terhadap PostgreSQL 16!).
class _DropResponseOnceClient extends http.BaseClient {
  _DropResponseOnceClient(this._inner);

  final http.Client _inner;
  bool dropNextSalesResponse = false;

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final response = await _inner.send(request);
    if (dropNextSalesResponse &&
        request.method == 'POST' &&
        request.url.path.endsWith('/pos/sales')) {
      dropNextSalesResponse = false;
      // Baca body hingga habis supaya server selesai commit ke PostgreSQL,
      // lalu lempar TimeoutException seolah koneksi putus sebelum client menerima respons!
      await response.stream.drain<void>();
      throw TimeoutException('Simulated network timeout after server commit');
    }
    return response;
  }

  @override
  void close() {
    _inner.close();
  }
}

void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  group('Fase 4 — 25 Real-Backend POS Integration Scenarios (NestJS + PostgreSQL 16 + SQLite)', () {
    late Process harnessProcess;
    late String baseUrl;
    late String ownerUsername;
    late String ownerPassword;
    late String ownerToken;

    final httpClient = http.Client();
    const cashierUsername = 'kasir_mobile_it';
    const cashierPassword = 'CashierMobilePassword#2026';
    const ownerPin = '482916';

    Future<Map<String, dynamic>> ownerRequest(
      String method,
      String path, {
      Map<String, dynamic>? body,
      String? idempotencyKey,
      int expectedStatus = 200,
    }) async {
      final uri = Uri.parse('$baseUrl$path');
      final req = http.Request(method, uri);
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
        reason: 'Owner $method $path failed (${res.statusCode}): ${res.body}',
      );
      return jsonDecode(res.body) as Map<String, dynamic>;
    }

    setUpAll(() async {
      final harnessScript = File('test/integration/real_backend_harness.mjs').absolute.path;
      expect(File(harnessScript).existsSync(), isTrue, reason: 'Harness script not found');

      harnessProcess = await Process.start('node', [harnessScript]);
      final stderrBuf = StringBuffer();
      harnessProcess.stderr.transform(utf8.decoder).listen(stderrBuf.write);

      final readyLine = await harnessProcess.stdout
          .transform(utf8.decoder)
          .transform(const LineSplitter())
          .firstWhere((line) => line.trim().startsWith('{'))
          .timeout(
            const Duration(seconds: 35),
            onTimeout: () => throw TimeoutException(
              'Real backend harness timed out. stderr:\n$stderrBuf',
            ),
          );

      final readyJson = jsonDecode(readyLine) as Map<String, dynamic>;
      expect(readyJson['ready'], isTrue);
      baseUrl = readyJson['baseUrl'] as String;
      ownerUsername = readyJson['ownerUsername'] as String;
      ownerPassword = readyJson['ownerPassword'] as String;

      // Owner login (WEB_ADMIN)
      final loginRes = await httpClient.post(
        Uri.parse('$baseUrl/auth/login'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'username': ownerUsername,
          'password': ownerPassword,
          'clientType': 'WEB_ADMIN',
        }),
      );
      expect(loginRes.statusCode, 200, reason: loginRes.body);
      ownerToken = (jsonDecode(loginRes.body) as Map<String, dynamic>)['data']['accessToken'] as String;

      // Owner sets 6-digit PIN (OPEN-02)
      await ownerRequest(
        'PUT',
        '/auth/owner-pin',
        body: {
          'currentPassword': ownerPassword,
          'pin': ownerPin,
          'confirmPin': ownerPin,
        },
        expectedStatus: 200,
      );

      // Owner creates individual Cashier account
      await ownerRequest(
        'POST',
        '/users',
        body: {
          'username': cashierUsername,
          'fullName': 'Kasir Integrasi',
          'password': cashierPassword,
        },
        expectedStatus: 201,
      );
    });

    tearDownAll(() async {
      httpClient.close();
      harnessProcess.kill(ProcessSignal.sigterm);
      await harnessProcess.exitCode.timeout(
        const Duration(seconds: 10),
        onTimeout: () {
          harnessProcess.kill(ProcessSignal.sigkill);
          return -1;
        },
      );
    });

    test('executes all 25 end-to-end POS scenarios cleanly against live NestJS + PG16', () async {
      // Seed real catalog & stock via Owner Admin API
      final catRes = await ownerRequest(
        'POST',
        '/categories',
        body: {'name': 'Sembako', 'slug': 'sembako'},
        expectedStatus: 201,
      );
      final categoryId = catRes['data']['id'] as String;

      // Product 1: Multi-unit SHARED product (Botol + Karton) with factory barcode & internal QR
      final prodMinyakRes = await ownerRequest(
        'POST',
        '/products',
        body: {
          'sku': 'MNYK-1L',
          'name': 'Minyak Goreng 1L',
          'slug': 'minyak-goreng-1l',
          'categoryId': categoryId,
          'stockMode': 'SHARED',
          'stockPools': [
            {'name': 'Stok Utama', 'baseUnit': 'btl', 'minStockQty': '5.000', 'targetStockQty': '50.000'},
          ],
          'units': [
            {
              'stockPoolIndex': 0,
              'name': 'Botol 1L',
              'unitSymbol': 'btl',
              'deductionQty': '1.000',
              'sellPrice': 20000,
              'isDefaultWebUnit': true,
              'codes': [
                {'codeType': 'FACTORY_BARCODE', 'code': '8990001112223'},
              ],
            },
            {
              'stockPoolIndex': 0,
              'name': 'Karton 12 Botol',
              'unitSymbol': 'krt',
              'deductionQty': '12.000',
              'sellPrice': 230000,
              'codes': [
                {'codeType': 'INTERNAL_QR', 'code': 'CMQR-MG-KRT-01'},
              ],
            },
          ],
        },
        expectedStatus: 201,
      );
      final poolMinyakId = prodMinyakRes['data']['stockPools'][0]['id'] as String;
      final unitsMinyak = (prodMinyakRes['data']['units'] as List<dynamic>).cast<Map<String, dynamic>>();
      final unitBotolId = unitsMinyak.firstWhere((u) => u['unitSymbol'] == 'btl')['id'] as String;
      final unitKartonId = unitsMinyak.firstWhere((u) => u['unitSymbol'] == 'krt')['id'] as String;

      // Product 2: Barcode-less bulk product with fractional qty allowed
      final prodBerasRes = await ownerRequest(
        'POST',
        '/products',
        body: {
          'sku': 'BRS-CRH',
          'name': 'Beras Curah Premium',
          'slug': 'beras-curah-premium',
          'categoryId': categoryId,
          'stockMode': 'SHARED',
          'stockPools': [
            {'name': 'Stok Curah', 'baseUnit': 'kg', 'minStockQty': '5.000', 'targetStockQty': '50.000'},
          ],
          'units': [
            {
              'stockPoolIndex': 0,
              'name': 'Kilogram',
              'unitSymbol': 'kg',
              'deductionQty': '1.000',
              'sellPrice': 16000,
              'allowFractionalQty': true,
              'isDefaultWebUnit': true,
            },
          ],
        },
        expectedStatus: 201,
      );
      final poolBerasId = prodBerasRes['data']['stockPools'][0]['id'] as String;
      final unitBerasId = prodBerasRes['data']['units'][0]['id'] as String;

      // Opening balances: 100 btl @ Rp15.000; 50.000 kg @ Rp12.000
      await ownerRequest(
        'POST',
        '/inventory/opening-balance',
        idempotencyKey: IdempotencyHelper.generateUuidV4(),
        body: {'stockPoolId': poolMinyakId, 'qty': '100.000', 'unitCost': '15000.0000'},
        expectedStatus: 201,
      );
      await ownerRequest(
        'POST',
        '/inventory/opening-balance',
        idempotencyKey: IdempotencyHelper.generateUuidV4(),
        body: {'stockPoolId': poolBerasId, 'qty': '50.000', 'unitCost': '12000.0000'},
        expectedStatus: 201,
      );

      // Build REAL Flutter POS Mobile stack (SQLite FFI + Keystore + Repositories + Controllers)
      final db = PosDatabase(
        databasePathOverride: inMemoryDatabasePath,
        databaseFactoryOverride: databaseFactoryFfi,
      );
      final storage = InMemorySecureStorage();
      final connectivity = ConnectivityService(initialOnline: true);
      final dropClient = _DropResponseOnceClient(http.Client());
      final apiClient = PosApiClient(
        baseUrl: baseUrl,
        secureStorage: storage,
        httpClient: dropClient,
      );
      final deviceIdentity = DeviceIdentityService(secureStorage: storage);
      final authRepo = AuthRepository(
        apiClient: apiClient,
        secureStorage: storage,
        deviceIdentity: deviceIdentity,
      );
      final authController = AuthController(
        authRepository: authRepo,
        deviceIdentity: deviceIdentity,
        secureStorage: storage,
        apiClient: apiClient,
        pendingPollInterval: const Duration(hours: 1),
      );
      final syncRepo = CatalogSyncRepository(apiClient: apiClient, database: db);
      final catalogRepo = CatalogRepository(database: db, apiClient: apiClient);
      final cartRepo = CartRepository(database: db, apiClient: apiClient);
      final cartController = CartController(cartRepository: cartRepo);
      final approvalRepo = OwnerApprovalRepository(apiClient: apiClient);
      final checkoutRepo = CheckoutRepository(database: db, apiClient: apiClient);
      final checkoutController = CheckoutController(
        checkoutRepository: checkoutRepo,
        cartController: cartController,
        connectivity: connectivity,
      );
      final receiptRepo = ReceiptRepository(apiClient: apiClient);
      final historyRepo = SalesHistoryRepository(apiClient: apiClient);

      addTearDown(() async {
        authController.dispose();
        connectivity.dispose();
        apiClient.dispose();
        await db.close();
      });

      // === SCENARIO 1: Install & persistent device UUID v4 ===
      final deviceUuid = await deviceIdentity.getOrCreateDeviceIdentifier();
      expect(IdempotencyHelper.isValidUuidV4(deviceUuid), isTrue);
      final persistedUuid = await DeviceIdentityService(secureStorage: storage)
          .getOrCreateDeviceIdentifier();
      expect(persistedUuid, deviceUuid);

      // === SCENARIO 2 & 3: Cashier individual login -> POS_PENDING ===
      final loginOk = await authController.login(
        username: cashierUsername,
        password: cashierPassword,
        customDeviceName: 'HP Kasir Test 01',
      );
      expect(loginOk, isTrue);
      expect(authController.state, AuthFlowState.pendingApproval);
      expect(authController.session?.tokenScope, 'POS_PENDING');
      expect(authController.session?.device?.status, 'PENDING');
      final deviceId = authController.session!.device!.id;

      // === SCENARIO 4: POS endpoints rejected while POS_PENDING ===
      await expectLater(
        () => syncRepo.syncCatalog(),
        throwsA(isA<ApiException>().having((e) => e.statusCode, 'statusCode', 403)),
      );

      // === SCENARIO 5: Owner activates device ===
      await ownerRequest('POST', '/devices/$deviceId/activate', expectedStatus: 200);

      // === SCENARIO 6: App detects ACTIVE and executes POST /auth/session/upgrade ===
      final upgraded = await authController.checkEnrollmentAndUpgrade();
      expect(upgraded, isTrue);
      expect(authController.state, AuthFlowState.active);
      expect(authController.session?.tokenScope, 'POS_ACTIVE');
      expect(await storage.read(SecureStorageKeys.refreshToken), isNotNull);

      // === SCENARIO 7: Initial full catalog sync into SQLite ===
      final fullSync = await syncRepo.syncCatalog();
      expect(fullSync.isDelta, isFalse);
      expect(fullSync.productsCount, 2);
      expect(fullSync.unitsCount, 3);
      expect(fullSync.codesCount, 2);
      expect(await syncRepo.getLastSyncCursor(), fullSync.serverTime);

      // === SCENARIO 8: Delta sync (updatedSince) after Owner updates unit price ===
      await Future<void>.delayed(const Duration(milliseconds: 50));
      await ownerRequest(
        'PATCH',
        '/product-units/$unitBotolId',
        body: {'sellPrice': 21000, 'reason': 'Penyesuaian harga pemasok'},
        expectedStatus: 200,
      );
      final deltaSync = await syncRepo.syncCatalog();
      expect(deltaSync.isDelta, isTrue);

      // === SCENARIO 9: Product search in SQLite ===
      final searchMinyak = await catalogRepo.searchProducts(query: 'Minyak');
      expect(searchMinyak.length, 1);
      final cachedBotol = searchMinyak.first.units.firstWhere((u) => u.id == unitBotolId);
      expect(cachedBotol.sellPrice, 21000, reason: 'Delta sync updated local SQLite price');

      // === SCENARIO 10: Scan factory barcode -> exact product_unit (Botol) ===
      final barcodeHit = await catalogRepo.lookupByCode('8990001112223', isOnline: true);
      expect(barcodeHit, isNotNull);
      expect(barcodeHit!.productUnitId, unitBotolId);
      expect(barcodeHit.codeType, 'FACTORY_BARCODE');
      expect(barcodeHit.fromCache, isFalse);

      // === SCENARIO 11: Scan internal QR -> exact product_unit (Karton) ===
      final qrHit = await catalogRepo.lookupByCode('CMQR-MG-KRT-01', isOnline: true);
      expect(qrHit, isNotNull);
      expect(qrHit!.productUnitId, unitKartonId);
      expect(qrHit.codeType, 'INTERNAL_QR');

      // === SCENARIO 12: Add barcode-less product via manual SQLite search ===
      final searchBeras = await catalogRepo.searchProducts(query: 'Beras Curah');
      expect(searchBeras.length, 1);
      final berasProduct = searchBeras.first;
      final berasUnit = berasProduct.units.first;
      expect(berasUnit.id, unitBerasId);
      expect(berasUnit.allowFractionalQty, isTrue);

      // === SCENARIO 13 & 14: Multi-unit cart + fractional qty (and reject fractional on discrete) ===
      final discreteErr = await cartController.addOrIncrementItem(
        productUnitId: barcodeHit.productUnitId,
        productId: barcodeHit.productId,
        productName: barcodeHit.productName,
        unitName: barcodeHit.unitName,
        unitSymbol: barcodeHit.unitSymbol,
        qty: DecimalQty.tryParse('1.5')!,
        defaultUnitPrice: barcodeHit.sellPrice,
        allowFractionalQty: barcodeHit.allowFractionalQty,
      );
      expect(discreteErr, isNotNull);

      expect(
        await cartController.addOrIncrementItem(
          productUnitId: barcodeHit.productUnitId,
          productId: barcodeHit.productId,
          productName: barcodeHit.productName,
          unitName: barcodeHit.unitName,
          unitSymbol: barcodeHit.unitSymbol,
          qty: DecimalQty.tryParse('2')!,
          defaultUnitPrice: 20000, // sengaja stale untuk uji PRICE_CHANGED di Scenario 15!
          allowFractionalQty: barcodeHit.allowFractionalQty,
          codeScanned: barcodeHit.code,
        ),
        isNull,
      );
      expect(
        await cartController.addOrIncrementItem(
          productUnitId: qrHit.productUnitId,
          productId: qrHit.productId,
          productName: qrHit.productName,
          unitName: qrHit.unitName,
          unitSymbol: qrHit.unitSymbol,
          qty: DecimalQty.one,
          defaultUnitPrice: qrHit.sellPrice,
          allowFractionalQty: qrHit.allowFractionalQty,
          codeScanned: qrHit.code,
        ),
        isNull,
      );
      expect(
        await cartController.addOrIncrementItem(
          productUnitId: berasUnit.id,
          productId: berasProduct.id,
          productName: berasProduct.name,
          unitName: berasUnit.name,
          unitSymbol: berasUnit.unitSymbol,
          qty: DecimalQty.tryParse('1.5')!,
          defaultUnitPrice: berasUnit.sellPrice,
          allowFractionalQty: berasUnit.allowFractionalQty,
        ),
        isNull,
      );
      expect(cartController.lineCount, 3);

      // === SCENARIO 15: Server cart validation (PRICE_CHANGED + below-cost approval needed) ===
      // Set override Rp14.000 (di bawah modal Rp15.000) pada Botol
      await cartController.setPriceOverride(
        productUnitId: unitBotolId,
        overridePrice: 14000,
        reason: 'Botol penyok',
      );
      var valRes = await cartController.validateWithServer();
      expect(valRes, isNotNull);
      expect(valRes!.valid, isFalse);
      final botolVal = valRes.findItem(unitBotolId)!;
      expect(botolVal.hasPriceChanged, isTrue, reason: 'Stale default price 20000 vs server 21000');
      expect(botolVal.needsApproval, isTrue, reason: 'Below-cost Rp14.000 requires Owner PIN');

      // Terima harga baku server (Rp21.000)
      await cartController.acceptServerDefaultPrice(unitBotolId, botolVal.defaultUnitPrice);

      // === SCENARIO 16: Owner 6-digit PIN approval -> single-use approvalToken ===
      final approval = await approvalRepo.requestOverrideApproval(
        ownerPin: ownerPin,
        productUnitId: unitBotolId,
        finalUnitPrice: 14000,
        reason: 'Botol penyok',
      );
      expect(approval.approvalToken, isNotEmpty);
      expect(approval.approvalMethod, 'OWNER_PIN');
      expect(
        cartController.attachApprovalToken(
          productUnitId: unitBotolId,
          expectedFinalUnitPrice: 14000,
          approvalToken: approval.approvalToken,
          approverFullName: approval.approverFullName,
        ),
        isTrue,
      );

      // Re-validate -> now 100% VALID!
      valRes = await cartController.validateWithServer();
      expect(valRes, isNotNull);
      expect(valRes!.valid, isTrue);
      // 2*14000 (28000) + 1*230000 (230000) + 1.5*16000 (24000) = 282000
      expect(valRes.totalAmount, 282000);

      // === SCENARIO 17: Cash checkout (CASH with tenderedAmount & change) ===
      final cashSale = await checkoutController.submitCheckout(
        payments: const [
          CheckoutPaymentInput(method: 'CASH', amount: 282000, tenderedAmount: 300000),
        ],
        note: 'Checkout tunai multi-satuan + pecahan + PIN Owner',
      );
      expect(cashSale, isNotNull);
      expect(cashSale!.status, 'COMPLETED');
      expect(cashSale.paymentStatus, 'paid');
      expect(cashSale.totalAmount, 282000);
      expect(cashSale.idempotentReplayed, isFalse);
      expect(cartController.isEmpty, isTrue);

      // === SCENARIO 18: Non-cash checkout (QRIS_MANUAL) ===
      await cartController.addOrIncrementItem(
        productUnitId: unitBotolId,
        productId: barcodeHit.productId,
        productName: barcodeHit.productName,
        unitName: barcodeHit.unitName,
        unitSymbol: barcodeHit.unitSymbol,
        qty: DecimalQty.one,
        defaultUnitPrice: 21000,
        allowFractionalQty: false,
      );
      final qrisVal = await cartController.validateWithServer();
      expect(qrisVal?.valid, isTrue);
      final qrisSale = await checkoutController.submitCheckout(
        payments: const [
          CheckoutPaymentInput(
            method: 'QRIS_MANUAL',
            amount: 21000,
            externalReference: 'QRIS-REF-001',
          ),
        ],
      );
      expect(qrisSale, isNotNull);
      expect(qrisSale!.totalAmount, 21000);

      // === SCENARIO 19: Split payment (CASH + BANK_TRANSFER) ===
      await cartController.addOrIncrementItem(
        productUnitId: unitBotolId,
        productId: barcodeHit.productId,
        productName: barcodeHit.productName,
        unitName: barcodeHit.unitName,
        unitSymbol: barcodeHit.unitSymbol,
        qty: DecimalQty.tryParse('2')!,
        defaultUnitPrice: 21000,
        allowFractionalQty: false,
      );
      final splitVal = await cartController.validateWithServer();
      expect(splitVal?.totalAmount, 42000);
      final splitSale = await checkoutController.submitCheckout(
        payments: const [
          CheckoutPaymentInput(method: 'CASH', amount: 20000, tenderedAmount: 20000),
          CheckoutPaymentInput(
            method: 'BANK_TRANSFER',
            amount: 22000,
            externalReference: 'TRF-BCA-9988',
          ),
        ],
      );
      expect(splitSale, isNotNull);
      expect(splitSale!.rawPayments.length, 2);

      // === SCENARIO 20: Idempotent retry after timeout (no duplicate sale in PG16!) ===
      await cartController.addOrIncrementItem(
        productUnitId: unitBotolId,
        productId: barcodeHit.productId,
        productName: barcodeHit.productName,
        unitName: barcodeHit.unitName,
        unitSymbol: barcodeHit.unitSymbol,
        qty: DecimalQty.one,
        defaultUnitPrice: 21000,
        allowFractionalQty: false,
      );
      await cartController.validateWithServer();

      // Drop HTTP response AFTER server commits sale to PG16!
      dropClient.dropNextSalesResponse = true;
      final timedOut = await checkoutController.submitCheckout(
        payments: const [
          CheckoutPaymentInput(method: 'CASH', amount: 21000, tenderedAmount: 25000),
        ],
      );
      expect(timedOut, isNull);
      expect(checkoutController.hasPendingCheckout, isTrue);
      final savedKey = checkoutController.pendingCheckout!.idempotencyKey;

      // Retry with exact same persisted UUID v4 key -> backend replays original sale!
      final replayedSale = await checkoutController.retryPendingCheckout();
      expect(replayedSale, isNotNull);
      expect(replayedSale!.idempotentReplayed, isTrue, reason: 'Backend MUST set X-Idempotent-Replayed: true');
      expect(checkoutController.hasPendingCheckout, isFalse);
      expect(IdempotencyHelper.isValidUuidV4(savedKey), isTrue);

      // === SCENARIO 21: Digital receipt ===
      final receipt = await receiptRepo.fetchReceipt(cashSale.saleId);
      expect(receipt.sale.id, cashSale.saleId);
      expect(receipt.sale.receiptNumber, cashSale.receiptNumber);
      expect(receipt.items.length, 3);
      expect(receipt.payments.first.changeAmount, 18000);
      final shareText = receipt.toShareableText(cashierName: 'Kasir Integrasi');
      expect(shareText, contains('WITA'));
      expect(shareText, contains(cashSale.receiptNumber));

      // === SCENARIO 22: Transaction history (verify exactly 4 sales, NO duplicate from Scenario 20!) ===
      final history = await historyRepo.fetchSales(page: 1, limit: 20);
      expect(history.totalItems, 4, reason: 'Must have exactly 4 sales (idempotent retry created 0 duplicates)');
      expect(history.items.map((e) => e.id), containsAll([cashSale.saleId, qrisSale.saleId, splitSale.saleId, replayedSale.saleId]));

      // === SCENARIO 23: Offline draft (offline lookup + SQLite draft + checkout strictly locked) ===
      connectivity.setOnlineForTest(false);
      final offlineLookup = await catalogRepo.lookupByCode('8990001112223', isOnline: false);
      expect(offlineLookup, isNotNull);
      expect(offlineLookup!.fromCache, isTrue);

      await cartController.addOrIncrementItem(
        productUnitId: offlineLookup.productUnitId,
        productId: offlineLookup.productId,
        productName: offlineLookup.productName,
        unitName: offlineLookup.unitName,
        unitSymbol: offlineLookup.unitSymbol,
        qty: DecimalQty.one,
        defaultUnitPrice: offlineLookup.sellPrice,
        allowFractionalQty: offlineLookup.allowFractionalQty,
      );

      final offlineCheckoutAttempt = await checkoutController.submitCheckout(
        payments: [CheckoutPaymentInput(method: 'CASH', amount: offlineLookup.sellPrice, tenderedAmount: offlineLookup.sellPrice)],
      );
      expect(offlineCheckoutAttempt, isNull);
      expect(
        checkoutController.errorMessage,
        'Anda sedang offline. Keranjang dapat disimpan sebagai draft lokal, tetapi transaksi tidak dapat diselesaikan sampai koneksi kembali.',
      );

      // === SCENARIO 24: Online revalidation -> checkout succeeds ===
      connectivity.setOnlineForTest(true);
      final reval = await cartController.validateWithServer();
      expect(reval?.valid, isTrue);
      final onlineAfterOfflineSale = await checkoutController.submitCheckout(
        payments: [
          CheckoutPaymentInput(
            method: 'CASH',
            amount: reval!.totalAmount,
            tenderedAmount: reval.totalAmount,
          ),
        ],
      );
      expect(onlineAfterOfflineSale, isNotNull);
      expect(onlineAfterOfflineSale!.status, 'COMPLETED');

      // === SCENARIO 25: Device revoked by Owner -> 403 DEVICE_REVOKED, clears tokens, keeps UUID! ===
      await ownerRequest('POST', '/devices/$deviceId/revoke', expectedStatus: 200);

      await expectLater(
        () => historyRepo.fetchSales(),
        throwsA(isA<ApiException>().having((e) => e.isDeviceRevoked, 'isDeviceRevoked', isTrue)),
      );
      expect(authController.state, AuthFlowState.revoked);
      expect(await storage.read(SecureStorageKeys.accessToken), isNull);
      expect(await storage.read(SecureStorageKeys.refreshToken), isNull);
      // UUID perangkat di Keystore HARUS tetap sama (tidak diregenerasi!)
      expect(await deviceIdentity.getOrCreateDeviceIdentifier(), deviceUuid);
    });
  });
}
