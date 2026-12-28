import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:cahaya_maspul_pos/core/config/app_config.dart';
import 'package:cahaya_maspul_pos/core/database/pos_database.dart';
import 'package:cahaya_maspul_pos/core/errors/api_exception.dart';
import 'package:cahaya_maspul_pos/core/network/connectivity_service.dart';
import 'package:cahaya_maspul_pos/core/network/pos_api_client.dart';
import 'package:cahaya_maspul_pos/core/storage/secure_storage_service.dart';
import 'package:cahaya_maspul_pos/core/utils/decimal_qty.dart';
import 'package:cahaya_maspul_pos/core/utils/formatters.dart';
import 'package:cahaya_maspul_pos/core/utils/idempotency.dart';
import 'package:cahaya_maspul_pos/features/cart/data/cart_repository.dart';
import 'package:cahaya_maspul_pos/features/cart/presentation/cart_controller.dart';
import 'package:cahaya_maspul_pos/features/catalog/data/catalog_repository.dart';
import 'package:cahaya_maspul_pos/features/checkout/data/checkout_repository.dart';
import 'package:cahaya_maspul_pos/features/checkout/domain/checkout_models.dart';
import 'package:cahaya_maspul_pos/features/checkout/presentation/checkout_controller.dart';
import 'package:cahaya_maspul_pos/features/device/data/device_identity_service.dart';
import 'package:cahaya_maspul_pos/features/sync/data/catalog_sync_repository.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  PosDatabase createInMemoryDb() => PosDatabase(
        databasePathOverride: inMemoryDatabasePath,
        databaseFactoryOverride: databaseFactoryFfi,
      );

  group('AppConfig & Environment', () {
    test('default development config points to Android emulator host 10.0.2.2', () {
      final cfg = AppConfig.fromEnvironment();
      expect(cfg.environment, AppEnvironment.development);
      expect(cfg.apiBaseUrl, 'http://10.0.2.2:3000/api/v1');
      expect(cfg.allowRuntimeBaseUrlOverride, isTrue);
    });

    test('production mode enforces HTTPS and strips trailing slashes', () {
      expect(
        AppConfig.normalizeBaseUrl('https://api.cahayamaspul.id/api/v1///', requireHttps: true),
        'https://api.cahayamaspul.id/api/v1',
      );
      expect(
        () => AppConfig.normalizeBaseUrl('http://api.cahayamaspul.id/api/v1', requireHttps: true),
        throwsArgumentError,
      );
    });
  });

  group('DecimalQty & PosFormatters (No Floating Point Money/Qty)', () {
    test('parses whole, dot-decimal, and comma-decimal quantities cleanly', () {
      expect(DecimalQty.tryParse('2')?.milliUnits, 2000);
      expect(DecimalQty.tryParse('1.5')?.toApiString(), '1.500');
      expect(DecimalQty.tryParse('0,25')?.toDisplayString(), '0,25');
      expect(DecimalQty.tryParse('1.2345'), isNull);
      expect(DecimalQty.tryParse('-1'), isNull);
    });

    test('computes half-up Rupiah subtotals and discount percentage safely', () {
      final qty = DecimalQty.tryParse('1.5')!;
      expect(qty.computeSubtotalIdr(16000), 24000);
      final frac = DecimalQty.tryParse('0.333')!;
      // 10000 * 333 / 1000 = 3330 exact
      expect(frac.computeSubtotalIdr(10000), 3330);
      expect(DecimalQty.computeDiscountPercent(20000, 19000), 5.0);
      expect(DecimalQty.computeDiscountPercent(20000, 18000), 10.0);
    });

    test('formats IDR Rupiah and deterministic Asia/Makassar (WITA UTC+8) timestamps', () {
      expect(PosFormatters.rupiah(70000), 'Rp70.000');
      expect(PosFormatters.rupiah(0), 'Rp0');
      expect(PosFormatters.rupiah(-5500), '-Rp5.500');
      // 2026-12-27T16:30:00Z -> 2026-12-28 00:30 WITA (UTC+8)
      expect(
        PosFormatters.witaDateTime('2026-12-27T16:30:00.000Z'),
        '28 Des 2026, 00:30 WITA',
      );
      expect(PosFormatters.storeTimezone, 'Asia/Makassar');
    });
  });

  group('DeviceIdentityService & SecureStorage', () {
    test('generates valid UUID v4 once and persists across service restarts', () async {
      final storage = InMemorySecureStorage();
      final service1 = DeviceIdentityService(secureStorage: storage);
      final uuid1 = await service1.getOrCreateDeviceIdentifier();

      expect(IdempotencyHelper.isValidUuidV4(uuid1), isTrue);

      // Simulate restart with a new DeviceIdentityService sharing the same Keystore
      final service2 = DeviceIdentityService(secureStorage: storage);
      final uuid2 = await service2.getOrCreateDeviceIdentifier();

      expect(uuid2, uuid1);
    });
  });

  group('PosApiClient (Single-Flight Refresh, Device Revoked, Idempotency)', () {
    test('deduplicates concurrent 401 responses into a single /auth/refresh call', () async {
      final storage = InMemorySecureStorage();
      final deviceUuid = IdempotencyHelper.generateUuidV4();
      await storage.write(SecureStorageKeys.deviceIdentifier, deviceUuid);
      await storage.write(SecureStorageKeys.accessToken, 'expired-token');
      await storage.write(SecureStorageKeys.refreshToken, 'refresh-token-1');

      int refreshCalls = 0;
      int protectedCalls = 0;

      final mockClient = MockClient((req) async {
        if (req.url.path.endsWith('/auth/refresh')) {
          refreshCalls++;
          await Future<void>.delayed(const Duration(milliseconds: 40));
          expect(req.headers['X-Device-Id'], deviceUuid);
          return http.Response(
            jsonEncode({
              'data': {
                'accessToken': 'fresh-access-token',
                'refreshToken': 'refresh-token-2',
              },
            }),
            200,
          );
        }

        protectedCalls++;
        if (req.headers['Authorization'] == 'Bearer expired-token') {
          return http.Response(
            jsonEncode({
              'error': {'code': 'UNAUTHORIZED', 'message': 'Token expired'},
            }),
            401,
          );
        }

        expect(req.headers['Authorization'], 'Bearer fresh-access-token');
        return http.Response(jsonEncode({'data': {'ok': true}}), 200);
      });

      final api = PosApiClient(
        baseUrl: 'http://127.0.0.1:3000/api/v1',
        secureStorage: storage,
        httpClient: mockClient,
      );

      final results = await Future.wait([
        api.get('/pos/sales'),
        api.get('/pos/sales'),
        api.get('/pos/sales'),
      ]);

      expect(results.length, 3);
      expect(refreshCalls, 1, reason: 'Concurrent 401s must trigger strictly 1 refresh call');
      expect(protectedCalls, 6, reason: '3 initial 401s + 3 retried successes');
      expect(await storage.read(SecureStorageKeys.accessToken), 'fresh-access-token');
      expect(await storage.read(SecureStorageKeys.refreshToken), 'refresh-token-2');
    });

    test('403 DEVICE_REVOKED clears session tokens while preserving device UUID', () async {
      final storage = InMemorySecureStorage();
      final deviceUuid = IdempotencyHelper.generateUuidV4();
      await storage.write(SecureStorageKeys.deviceIdentifier, deviceUuid);
      await storage.write(SecureStorageKeys.accessToken, 'active-token');
      await storage.write(SecureStorageKeys.refreshToken, 'active-refresh');

      String? revokedMsg;
      final mockClient = MockClient((req) async {
        return http.Response(
          jsonEncode({
            'error': {'code': 'DEVICE_REVOKED', 'message': 'Perangkat telah dicabut'},
          }),
          403,
        );
      });

      final api = PosApiClient(
        baseUrl: 'http://127.0.0.1:3000/api/v1',
        secureStorage: storage,
        httpClient: mockClient,
      );
      api.onDeviceRevoked = (msg) => revokedMsg = msg;

      await expectLater(
        () => api.get('/pos/sales'),
        throwsA(isA<ApiException>().having((e) => e.isDeviceRevoked, 'isDeviceRevoked', isTrue)),
      );

      expect(revokedMsg, isNotNull);
      expect(await storage.read(SecureStorageKeys.accessToken), isNull);
      expect(await storage.read(SecureStorageKeys.refreshToken), isNull);
      // Device UUID MUST remain untouched!
      expect(await storage.read(SecureStorageKeys.deviceIdentifier), deviceUuid);
    });

    test('maps SocketException and sends Idempotency-Key + detects X-Idempotent-Replayed', () async {
      final storage = InMemorySecureStorage();
      final key = IdempotencyHelper.generateUuidV4();

      final replayClient = MockClient((req) async {
        expect(req.headers['Idempotency-Key'], key);
        expect(req.headers['X-Request-Id'], isNotEmpty);
        return http.Response(
          jsonEncode({'data': {'sale': {'id': 'sale-1'}}}),
          201,
          headers: {'x-idempotent-replayed': 'true'},
        );
      });

      final api = PosApiClient(
        baseUrl: 'http://127.0.0.1:3000/api/v1',
        secureStorage: storage,
        httpClient: replayClient,
      );

      final res = await api.post('/pos/sales', body: {'items': []}, idempotencyKey: key);
      expect(res.idempotentReplayed, isTrue);

      final netErrorApi = PosApiClient(
        baseUrl: 'http://127.0.0.1:3000/api/v1',
        secureStorage: storage,
        httpClient: MockClient((_) => throw const SocketException('No route to host')),
      );

      await expectLater(
        () => netErrorApi.get('/pos/sales'),
        throwsA(isA<ApiException>().having((e) => e.isNetworkError, 'isNetworkError', isTrue)),
      );
    });
  });

  group('CatalogSyncRepository & CatalogRepository (SQLite Full + Delta Sync)', () {
    test('performs full sync, delta sync, filters deactivated items, and supports offline lookup', () async {
      final db = createInMemoryDb();
      final storage = InMemorySecureStorage();
      int callCount = 0;

      final mockClient = MockClient((req) async {
        callCount++;
        if (callCount == 1) {
          expect(req.url.queryParameters['updatedSince'], isNull);
          return http.Response(
            jsonEncode({
              'data': {
                'serverTime': '2026-12-28T01:00:00.000Z',
                'isDelta': false,
                'policy': {'priceOverridePolicyMode': 'OWNER_PIN', 'maxCashierDiscountPct': '5.00'},
                'categories': [
                  {'id': 'cat-1', 'name': 'Sembako', 'slug': 'sembako', 'sortOrder': 1, 'isActive': true},
                ],
                'products': [
                  {
                    'id': 'prod-1',
                    'sku': 'MG-001',
                    'name': 'Minyak Goreng 1L',
                    'slug': 'minyak-goreng-1l',
                    'categoryId': 'cat-1',
                    'stockMode': 'SHARED',
                    'isActive': true,
                  },
                  {
                    'id': 'prod-2',
                    'sku': 'BR-001',
                    'name': 'Beras Curah',
                    'slug': 'beras-curah',
                    'categoryId': 'cat-1',
                    'stockMode': 'SHARED',
                    'isActive': true,
                  },
                ],
                'stockPools': [
                  {'id': 'pool-1', 'productId': 'prod-1', 'name': 'Utama', 'baseUnit': 'botol', 'availableQty': '50.000', 'isActive': true},
                  {'id': 'pool-2', 'productId': 'prod-2', 'name': 'Utama', 'baseUnit': 'kg', 'availableQty': '20.000', 'isActive': true},
                ],
                'productUnits': [
                  {
                    'id': 'unit-1',
                    'productId': 'prod-1',
                    'stockPoolId': 'pool-1',
                    'name': 'Botol',
                    'unitSymbol': 'btl',
                    'deductionQty': '1.000',
                    'sellPrice': 20000,
                    'allowFractionalQty': false,
                    'isActive': true,
                  },
                  {
                    'id': 'unit-2',
                    'productId': 'prod-2',
                    'stockPoolId': 'pool-2',
                    'name': 'Kilogram',
                    'unitSymbol': 'kg',
                    'deductionQty': '1.000',
                    'sellPrice': 15000,
                    'allowFractionalQty': true,
                    'isActive': true,
                  },
                ],
                'productCodes': [
                  {
                    'id': 'code-1',
                    'productUnitId': 'unit-1',
                    'code': '8990001112223',
                    'codeType': 'FACTORY_BARCODE',
                    'isActive': true,
                  },
                ],
              },
            }),
            200,
          );
        }

        // Second call: Delta sync with updatedSince cursor
        expect(req.url.queryParameters['updatedSince'], '2026-12-28T01:00:00.000Z');
        return http.Response(
          jsonEncode({
            'data': {
              'serverTime': '2026-12-28T02:00:00.000Z',
              'isDelta': true,
              'policy': {'priceOverridePolicyMode': 'OWNER_PIN', 'maxCashierDiscountPct': '5.00'},
              'categories': [],
              'products': [
                {
                  'id': 'prod-2',
                  'sku': 'BR-001',
                  'name': 'Beras Curah',
                  'slug': 'beras-curah',
                  'categoryId': 'cat-1',
                  'stockMode': 'SHARED',
                  'isActive': false, // Deactivated on server!
                },
              ],
              'stockPools': [],
              'productUnits': [
                {
                  'id': 'unit-1',
                  'productId': 'prod-1',
                  'stockPoolId': 'pool-1',
                  'name': 'Botol',
                  'unitSymbol': 'btl',
                  'deductionQty': '1.000',
                  'sellPrice': 21000, // Price updated!
                  'allowFractionalQty': false,
                  'isActive': true,
                },
              ],
              'productCodes': [],
            },
          }),
          200,
        );
      });

      final api = PosApiClient(
        baseUrl: 'http://127.0.0.1:3000/api/v1',
        secureStorage: storage,
        httpClient: mockClient,
      );
      final syncRepo = CatalogSyncRepository(apiClient: api, database: db);
      final catalogRepo = CatalogRepository(database: db, apiClient: api);

      // 1. Full Sync
      final fullRes = await syncRepo.syncCatalog();
      expect(fullRes.isDelta, isFalse);
      expect(await syncRepo.getLastSyncCursor(), '2026-12-28T01:00:00.000Z');

      var products = await catalogRepo.searchProducts();
      expect(products.length, 2);

      // Offline lookup by barcode
      final lookup = await catalogRepo.lookupByCode('8990001112223', isOnline: false);
      expect(lookup, isNotNull);
      expect(lookup!.fromCache, isTrue);
      expect(lookup.productUnitId, 'unit-1');
      expect(lookup.sellPrice, 20000);

      // 2. Delta Sync
      final deltaRes = await syncRepo.syncCatalog();
      expect(deltaRes.isDelta, isTrue);
      expect(await syncRepo.getLastSyncCursor(), '2026-12-28T02:00:00.000Z');

      products = await catalogRepo.searchProducts();
      expect(products.length, 1, reason: 'Deactivated product must be excluded from active search');
      expect(products.first.units.first.sellPrice, 21000);

      await db.close();
    });
  });

  group('CartController & CartRepository (Multi-Unit, Fractional, SQLite Draft Security)', () {
    test('supports multi-unit same product, rejects fractional on discrete unit, never persists approvalToken', () async {
      final db = createInMemoryDb();
      final storage = InMemorySecureStorage();
      final api = PosApiClient(
        baseUrl: 'http://127.0.0.1:3000/api/v1',
        secureStorage: storage,
        httpClient: MockClient((_) async => http.Response('{}', 200)),
      );
      final cartRepo = CartRepository(database: db, apiClient: api);
      final cart = CartController(cartRepository: cartRepo);

      // Reject fractional on non-fractional unit
      final fracErr = await cart.addOrIncrementItem(
        productUnitId: 'unit-botol',
        productId: 'prod-1',
        productName: 'Minyak Goreng',
        unitName: 'Botol',
        unitSymbol: 'btl',
        qty: DecimalQty.tryParse('1.5')!,
        defaultUnitPrice: 20000,
        allowFractionalQty: false,
      );
      expect(fracErr, isNotNull);
      expect(cart.isEmpty, isTrue);

      // Add Botol (2) & Karton (1) of same product + Beras (1.5 kg)
      expect(
        await cart.addOrIncrementItem(
          productUnitId: 'unit-botol',
          productId: 'prod-1',
          productName: 'Minyak Goreng',
          unitName: 'Botol',
          unitSymbol: 'btl',
          qty: DecimalQty.tryParse('2')!,
          defaultUnitPrice: 20000,
          allowFractionalQty: false,
        ),
        isNull,
      );
      expect(
        await cart.addOrIncrementItem(
          productUnitId: 'unit-karton',
          productId: 'prod-1',
          productName: 'Minyak Goreng',
          unitName: 'Karton',
          unitSymbol: 'krt',
          qty: DecimalQty.tryParse('1')!,
          defaultUnitPrice: 230000,
          allowFractionalQty: false,
        ),
        isNull,
      );
      expect(
        await cart.addOrIncrementItem(
          productUnitId: 'unit-kg',
          productId: 'prod-2',
          productName: 'Beras Curah',
          unitName: 'Kilogram',
          unitSymbol: 'kg',
          qty: DecimalQty.tryParse('1.5')!,
          defaultUnitPrice: 16000,
          allowFractionalQty: true,
        ),
        isNull,
      );

      expect(cart.lineCount, 3);
      // 2*20000 + 1*230000 + 1.5*16000 = 40000 + 230000 + 24000 = 294000
      expect(cart.estimatedTotalAmount, 294000);

      // Apply price override + attach in-memory approval token
      expect(
        await cart.setPriceOverride(
          productUnitId: 'unit-botol',
          overridePrice: 18000,
          reason: 'Pelanggan tetap',
        ),
        isNull,
      );
      expect(
        cart.attachApprovalToken(
          productUnitId: 'unit-botol',
          expectedFinalUnitPrice: 18000,
          approvalToken: 'secret-single-use-jwt',
          approverFullName: 'Owner Toko',
        ),
        isTrue,
      );
      expect(cart.items.first.approvalToken, 'secret-single-use-jwt');

      // Verify SQLite NEVER persists approvalToken (reload in fresh controller)
      final reloadedCart = CartController(cartRepository: cartRepo);
      await reloadedCart.loadDraft();
      expect(reloadedCart.lineCount, 3);
      final reloadedBotol = reloadedCart.items.firstWhere((e) => e.productUnitId == 'unit-botol');
      expect(reloadedBotol.overridePrice, 18000);
      expect(reloadedBotol.approvalToken, isNull, reason: 'approvalToken MUST NOT be stored in SQLite');

      // Modifying quantity invalidates in-memory approvalToken
      await cart.updateQuantity('unit-botol', DecimalQty.tryParse('3')!);
      expect(cart.items.firstWhere((e) => e.productUnitId == 'unit-botol').approvalToken, isNull);

      await db.close();
    });
  });

  group('CheckoutController & CheckoutRepository (Offline Lock + Persistent Idempotency Recovery)', () {
    test('strictly blocks checkout when offline with required Indonesian notice', () async {
      final db = createInMemoryDb();
      final storage = InMemorySecureStorage();
      final connectivity = ConnectivityService(initialOnline: false);
      final api = PosApiClient(
        baseUrl: 'http://127.0.0.1:3000/api/v1',
        secureStorage: storage,
        httpClient: MockClient((_) async => throw StateError('Must not hit network offline')),
      );
      final cart = CartController(cartRepository: CartRepository(database: db, apiClient: api));
      await cart.addOrIncrementItem(
        productUnitId: 'unit-1',
        productId: 'prod-1',
        productName: 'Gula Pasir',
        unitName: 'Kg',
        unitSymbol: 'kg',
        qty: DecimalQty.one,
        defaultUnitPrice: 17000,
        allowFractionalQty: true,
      );

      final checkout = CheckoutController(
        checkoutRepository: CheckoutRepository(database: db, apiClient: api),
        cartController: cart,
        connectivity: connectivity,
      );

      final res = await checkout.submitCheckout(
        payments: const [CheckoutPaymentInput(method: 'CASH', amount: 17000, tenderedAmount: 20000)],
      );

      expect(res, isNull);
      expect(
        checkout.errorMessage,
        'Anda sedang offline. Keranjang dapat disimpan sebagai draft lokal, tetapi transaksi tidak dapat diselesaikan sampai koneksi kembali.',
      );
      expect(checkout.hasPendingCheckout, isFalse);

      await db.close();
    });

    test('persists pending checkout UUID v4 key across timeout/restart and replays identically', () async {
      final db = createInMemoryDb();
      final storage = InMemorySecureStorage();
      final connectivity = ConnectivityService(initialOnline: true);

      final seenKeys = <String>[];
      int attempt = 0;

      final api = PosApiClient(
        baseUrl: 'http://127.0.0.1:3000/api/v1',
        secureStorage: storage,
        httpClient: MockClient((req) async {
          attempt++;
          seenKeys.add(req.headers['Idempotency-Key'] ?? '');
          if (attempt == 1) {
            throw TimeoutException('Simulated timeout after server received request');
          }
          return http.Response(
            jsonEncode({
              'data': {
                'sale': {
                  'id': 'sale-recovered-1',
                  'receiptNumber': 'CM-20261228-0001',
                  'status': 'COMPLETED',
                  'paymentStatus': 'paid',
                  'totalAmount': 20000,
                },
                'items': [],
                'payments': [],
              },
            }),
            201,
            headers: {'x-idempotent-replayed': 'true'},
          );
        }),
      );

      final cartRepo = CartRepository(database: db, apiClient: api);
      final cart = CartController(cartRepository: cartRepo);
      await cart.addOrIncrementItem(
        productUnitId: 'unit-1',
        productId: 'prod-1',
        productName: 'Minyak',
        unitName: 'Botol',
        unitSymbol: 'btl',
        qty: DecimalQty.one,
        defaultUnitPrice: 20000,
        allowFractionalQty: false,
      );

      final checkoutRepo = CheckoutRepository(database: db, apiClient: api);
      final checkout1 = CheckoutController(
        checkoutRepository: checkoutRepo,
        cartController: cart,
        connectivity: connectivity,
      );

      // Attempt 1 times out -> pending checkout MUST remain persisted in SQLite!
      final failedRes = await checkout1.submitCheckout(
        payments: const [CheckoutPaymentInput(method: 'CASH', amount: 20000, tenderedAmount: 20000)],
      );
      expect(failedRes, isNull);
      expect(checkout1.hasPendingCheckout, isTrue);
      final pendingKey = checkout1.pendingCheckout!.idempotencyKey;
      expect(IdempotencyHelper.isValidUuidV4(pendingKey), isTrue);

      // Simulate app restart with fresh CheckoutController reading same SQLite
      final checkout2 = CheckoutController(
        checkoutRepository: checkoutRepo,
        cartController: cart,
        connectivity: connectivity,
      );
      await checkout2.loadPendingCheckout();
      expect(checkout2.hasPendingCheckout, isTrue);
      expect(checkout2.pendingCheckout!.idempotencyKey, pendingKey);

      // Retry pending checkout -> sends EXACT same UUID v4 key & succeeds with replay flag
      final recovered = await checkout2.retryPendingCheckout();
      expect(recovered, isNotNull);
      expect(recovered!.saleId, 'sale-recovered-1');
      expect(recovered.idempotentReplayed, isTrue);
      expect(seenKeys, [pendingKey, pendingKey]);
      expect(checkout2.hasPendingCheckout, isFalse);
      expect(cart.isEmpty, isTrue);

      await db.close();
    });
  });
}

