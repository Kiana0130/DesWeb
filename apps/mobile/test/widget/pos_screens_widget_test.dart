import 'dart:convert';

import 'package:cahaya_maspul_pos/core/config/app_config.dart';
import 'package:cahaya_maspul_pos/core/database/pos_database.dart';
import 'package:cahaya_maspul_pos/core/network/connectivity_service.dart';
import 'package:cahaya_maspul_pos/core/network/pos_api_client.dart';
import 'package:cahaya_maspul_pos/core/storage/app_preferences.dart';
import 'package:cahaya_maspul_pos/core/storage/secure_storage_service.dart';
import 'package:cahaya_maspul_pos/core/theme/app_theme.dart';
import 'package:cahaya_maspul_pos/core/utils/decimal_qty.dart';
import 'package:cahaya_maspul_pos/features/approval/data/owner_approval_repository.dart';
import 'package:cahaya_maspul_pos/features/approval/presentation/owner_approval_dialog.dart';
import 'package:cahaya_maspul_pos/features/auth/data/auth_repository.dart';
import 'package:cahaya_maspul_pos/features/auth/presentation/auth_controller.dart';
import 'package:cahaya_maspul_pos/features/auth/presentation/login_screen.dart';
import 'package:cahaya_maspul_pos/features/cart/data/cart_repository.dart';
import 'package:cahaya_maspul_pos/features/cart/presentation/cart_controller.dart';
import 'package:cahaya_maspul_pos/features/cart/presentation/cart_screen.dart';
import 'package:cahaya_maspul_pos/features/catalog/data/catalog_repository.dart';
import 'package:cahaya_maspul_pos/features/catalog/presentation/pos_home_screen.dart';
import 'package:cahaya_maspul_pos/features/checkout/data/checkout_repository.dart';
import 'package:cahaya_maspul_pos/features/checkout/presentation/checkout_controller.dart';
import 'package:cahaya_maspul_pos/features/checkout/presentation/checkout_screen.dart';
import 'package:cahaya_maspul_pos/features/device/data/device_identity_service.dart';
import 'package:cahaya_maspul_pos/features/device/presentation/pending_device_screen.dart';
import 'package:cahaya_maspul_pos/features/history/data/sales_history_repository.dart';
import 'package:cahaya_maspul_pos/features/receipt/data/receipt_repository.dart';
import 'package:cahaya_maspul_pos/features/receipt/domain/receipt_models.dart';
import 'package:cahaya_maspul_pos/features/receipt/presentation/receipt_screen.dart';
import 'package:cahaya_maspul_pos/features/scanner/presentation/scanner_screen.dart';
import 'package:cahaya_maspul_pos/features/sync/data/catalog_sync_repository.dart';
import 'package:cahaya_maspul_pos/features/sync/presentation/sync_controller.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:provider/provider.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _TestHarness {
  _TestHarness({
    required this.db,
    required this.storage,
    required this.connectivity,
    required this.apiClient,
    required this.authController,
    required this.syncController,
    required this.catalogRepository,
    required this.cartController,
    required this.approvalRepository,
    required this.checkoutController,
    required this.receiptRepository,
    required this.salesHistoryRepository,
  });

  final PosDatabase db;
  final InMemorySecureStorage storage;
  final ConnectivityService connectivity;
  final PosApiClient apiClient;
  final AuthController authController;
  final SyncController syncController;
  final CatalogRepository catalogRepository;
  final CartController cartController;
  final OwnerApprovalRepository approvalRepository;
  final CheckoutController checkoutController;
  final ReceiptRepository receiptRepository;
  final SalesHistoryRepository salesHistoryRepository;

  Widget wrap(Widget child) {
    return MultiProvider(
      providers: [
        Provider<AppConfig>.value(
          value: const AppConfig(
            environment: AppEnvironment.development,
            apiBaseUrl: 'http://127.0.0.1:3000/api/v1',
          ),
        ),
        Provider<PosApiClient>.value(value: apiClient),
        Provider<AppPreferences?>.value(value: null),
        Provider<CatalogRepository>.value(value: catalogRepository),
        Provider<OwnerApprovalRepository>.value(value: approvalRepository),
        Provider<ReceiptRepository>.value(value: receiptRepository),
        Provider<SalesHistoryRepository>.value(value: salesHistoryRepository),
        ChangeNotifierProvider<ConnectivityService>.value(value: connectivity),
        ChangeNotifierProvider<AuthController>.value(value: authController),
        ChangeNotifierProvider<SyncController>.value(value: syncController),
        ChangeNotifierProvider<CartController>.value(value: cartController),
        ChangeNotifierProvider<CheckoutController>.value(value: checkoutController),
      ],
      child: MaterialApp(
        theme: buildAppTheme(),
        home: child,
      ),
    );
  }

  Future<void> dispose() async {
    authController.dispose();
    connectivity.dispose();
    await db.close();
  }
}

Future<_TestHarness> _buildHarness({
  bool initialOnline = true,
  MockClientHandler? httpHandler,
}) async {
  final db = PosDatabase(
    databasePathOverride: inMemoryDatabasePath,
    databaseFactoryOverride: databaseFactoryFfi,
  );
  final storage = InMemorySecureStorage();
  final connectivity = ConnectivityService(initialOnline: initialOnline);
  final apiClient = PosApiClient(
    baseUrl: 'http://127.0.0.1:3000/api/v1',
    secureStorage: storage,
    httpClient: MockClient(
      httpHandler ?? (_) async => http.Response(jsonEncode({'data': {}}), 200),
    ),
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
  final syncController = SyncController(
    syncRepository: syncRepo,
    connectivity: connectivity,
  );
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

  return _TestHarness(
    db: db,
    storage: storage,
    connectivity: connectivity,
    apiClient: apiClient,
    authController: authController,
    syncController: syncController,
    catalogRepository: catalogRepo,
    cartController: cartController,
    approvalRepository: approvalRepo,
    checkoutController: checkoutController,
    receiptRepository: receiptRepo,
    salesHistoryRepository: historyRepo,
  );
}

void main() {
  setUpAll(() {
    TestWidgetsFlutterBinding.ensureInitialized();
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
    PackageInfo.setMockInitialValues(
      appName: 'Cahaya Maspul POS',
      packageName: 'com.cahayamaspul.cahaya_maspul_pos',
      version: '1.0.0',
      buildNumber: '1',
      buildSignature: '',
    );
  });

  testWidgets('LoginScreen validates empty fields and displays backend error', (tester) async {
    final h = await _buildHarness(
      httpHandler: (_) async => http.Response(
        jsonEncode({
          'error': {'code': 'INVALID_CREDENTIALS', 'message': 'Username atau kata sandi salah'},
        }),
        401,
      ),
    );
    addTearDown(() async => tester.runAsync(h.dispose));
    await tester.runAsync(() => h.authController.bootstrap());

    await tester.pumpWidget(h.wrap(const LoginScreen()));
    await tester.pumpAndSettle();

    expect(find.text('Cahaya Maspul POS'), findsOneWidget);

    // Submit empty form -> validation messages appear
    await tester.tap(find.byKey(const Key('login-submit')));
    await tester.pump();
    expect(find.text('Username wajib diisi.'), findsOneWidget);

    // Enter invalid credentials -> shows backend error
    await tester.enterText(find.byKey(const Key('login-username')), 'kasir_test');
    await tester.enterText(find.byKey(const Key('login-password')), 'salah123');
    await tester.tap(find.byKey(const Key('login-submit')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('login-error')), findsOneWidget);
  });

  testWidgets('PendingDeviceScreen displays account, UUID, status, and check button', (tester) async {
    final h = await _buildHarness(
      httpHandler: (req) async {
        if (req.url.path.endsWith('/auth/login')) {
          return http.Response(
            jsonEncode({
              'data': {
                'accessToken': 'pending-jwt',
                'tokenScope': 'POS_PENDING',
                'user': {
                  'id': 'u-1',
                  'username': 'kasir1',
                  'fullName': 'Kasir Pagi',
                  'role': 'CASHIER',
                },
                'device': {
                  'id': 'd-1',
                  'deviceIdentifier': '11111111-1111-4111-8111-111111111111',
                  'name': 'HP Kasir 1',
                  'status': 'PENDING',
                },
              },
            }),
            200,
          );
        }
        return http.Response(jsonEncode({'data': {}}), 200);
      },
    );
    addTearDown(() async => tester.runAsync(h.dispose));
    await tester.runAsync(() => h.authController.login(username: 'kasir1', password: 'Password123!'));

    await tester.pumpWidget(h.wrap(const PendingDeviceScreen()));
    await tester.pumpAndSettle();

    expect(find.text('Perangkat Menunggu Aktivasi Owner'), findsOneWidget);
    expect(find.text('Kasir Pagi (@kasir1)'), findsOneWidget);
    expect(find.text('HP Kasir 1'), findsOneWidget);
    expect(find.text('PENDING'), findsOneWidget);
    expect(find.byKey(const Key('check-enrollment-btn')), findsOneWidget);
  });

  testWidgets('CatalogScreen shows offline banner and searches cached products', (tester) async {
    final h = await _buildHarness(initialOnline: false);
    addTearDown(() async => tester.runAsync(h.dispose));

    // Seed local SQLite cache directly (inside runAsync for FFI isolate)
    await tester.runAsync(() async {
      final db = await h.db.database;
      await db.insert('categories_cache', {
        'id': 'c1',
        'name': 'Sembako',
        'slug': 'sembako',
        'sort_order': 1,
        'is_active': 1,
        'updated_at': '2026-12-28T00:00:00Z',
      });
      await db.insert('products_cache', {
        'id': 'p1',
        'sku': 'BR-01',
        'name': 'Beras Pandan Wangi',
        'slug': 'beras-pandan',
        'category_id': 'c1',
        'stock_mode': 'SHARED',
        'is_active': 1,
        'updated_at': '2026-12-28T00:00:00Z',
      });
      await db.insert('stock_pools_cache', {
        'id': 'sp1',
        'product_id': 'p1',
        'name': 'Utama',
        'base_unit': 'kg',
        'cached_available_qty': '25.000',
        'is_active': 1,
        'updated_at': '2026-12-28T00:00:00Z',
      });
      await db.insert('product_units_cache', {
        'id': 'u1',
        'product_id': 'p1',
        'stock_pool_id': 'sp1',
        'name': 'Kilogram',
        'unit_symbol': 'kg',
        'deduction_qty': '1.000',
        'sell_price': 16000,
        'allow_fractional_qty': 1,
        'is_active': 1,
        'updated_at': '2026-12-28T00:00:00Z',
      });
    });

    await tester.pumpWidget(h.wrap(const PosHomeScreen(autoSyncOnMount: false)));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 250)));
    await tester.pump();
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 250)));
    await tester.pump();

    expect(find.byKey(const Key('global-offline-banner')), findsOneWidget);
    expect(find.textContaining('Checkout terkunci hingga online'), findsOneWidget);
    expect(find.text('Beras Pandan Wangi'), findsOneWidget);
    expect(find.textContaining('Rp16.000'), findsOneWidget);
  });

  testWidgets('CartScreen shows Draft Lokal badge and locks checkout when offline', (tester) async {
    final h = await _buildHarness(initialOnline: false);
    addTearDown(() async => tester.runAsync(h.dispose));

    await tester.runAsync(
      () => h.cartController.addOrIncrementItem(
        productUnitId: 'u1',
        productId: 'p1',
        productName: 'Gula Pasir 1kg',
        unitName: 'Pack',
        unitSymbol: 'pck',
        qty: DecimalQty.tryParse('2')!,
        defaultUnitPrice: 17500,
        allowFractionalQty: false,
      ),
    );

    await tester.pumpWidget(h.wrap(const Scaffold(body: CartScreen())));
    await tester.pumpAndSettle();

    expect(find.text('Draft Lokal — Belum Tersinkronisasi'), findsOneWidget);
    expect(find.text('Gula Pasir 1kg'), findsOneWidget);
    expect(find.text('Rp35.000'), findsWidgets);
    expect(
      find.text(
        'Anda sedang offline. Keranjang dapat disimpan sebagai draft lokal, tetapi transaksi tidak dapat diselesaikan sampai koneksi kembali.',
      ),
      findsOneWidget,
    );

    final btn = tester.widget<ElevatedButton>(find.byKey(const Key('proceed-checkout-btn')));
    expect(btn.onPressed, isNull, reason: 'Checkout button MUST be disabled when offline');
  });

  testWidgets('OwnerApprovalDialog validates 6-digit PIN and submits masked PIN safely', (tester) async {
    final h = await _buildHarness(
      httpHandler: (req) async {
        final body = jsonDecode(req.body) as Map<String, dynamic>;
        if (body['ownerPin'] == '482916') {
          return http.Response(
            jsonEncode({
              'data': {
                'approvalToken': 'tok-123',
                'expiresInSeconds': 300,
                'approvalMethod': 'OWNER_PIN',
                'approvedBy': {'id': 'owner-1', 'fullName': 'Pemilik Toko'},
                'productUnitId': 'u1',
                'finalUnitPrice': 14000,
              },
            }),
            200,
          );
        }
        return http.Response(
          jsonEncode({
            'error': {'code': 'INVALID_OWNER_PIN', 'message': 'PIN salah'},
          }),
          403,
        );
      },
    );
    addTearDown(() async => tester.runAsync(h.dispose));

    OwnerApprovalTokenResult? dialogResult;
    await tester.pumpWidget(
      h.wrap(
        Scaffold(
          body: Builder(
            builder: (ctx) => ElevatedButton(
              onPressed: () async {
                dialogResult = await showDialog<OwnerApprovalTokenResult>(
                  context: ctx,
                  builder: (_) => const OwnerApprovalDialog(
                    productUnitId: 'u1',
                    productName: 'Minyak 1L',
                    unitName: 'Botol',
                    defaultUnitPrice: 20000,
                    proposedFinalPrice: 14000,
                    overrideReason: 'Kemasan penyok',
                  ),
                );
              },
              child: const Text('Open'),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();

    // Short PIN rejected client-side
    await tester.enterText(find.byKey(const Key('owner-pin-input')), '123');
    await tester.tap(find.byKey(const Key('owner-pin-submit')));
    await tester.pump();
    expect(find.text('PIN Owner harus tepat 6 digit angka.'), findsOneWidget);

    // Valid 6-digit PIN returns token result
    await tester.enterText(find.byKey(const Key('owner-pin-input')), '482916');
    await tester.tap(find.byKey(const Key('owner-pin-submit')));
    await tester.pumpAndSettle();

    expect(dialogResult, isNotNull);
    expect(dialogResult!.approvalToken, 'tok-123');
    expect(dialogResult!.approverFullName, 'Pemilik Toko');
  });

  testWidgets('CheckoutScreen calculates cash change and supports split payment row', (tester) async {
    final h = await _buildHarness(initialOnline: true);
    addTearDown(() async => tester.runAsync(h.dispose));

    await tester.runAsync(
      () => h.cartController.addOrIncrementItem(
        productUnitId: 'u1',
        productId: 'p1',
        productName: 'Beras 5kg',
        unitName: 'Sak',
        unitSymbol: 'sak',
        qty: DecimalQty.one,
        defaultUnitPrice: 70000,
        allowFractionalQty: false,
      ),
    );

    await tester.pumpWidget(h.wrap(const CheckoutScreen()));
    await tester.pumpAndSettle();

    expect(find.text('Rp70.000'), findsWidgets);

    // Update cash tendered via quick chip Rp100.000 -> change Rp30.000, then Uang Pas -> Rp0
    await tester.tap(find.text('Rp100.000'));
    await tester.pump();
    expect(find.text('Kembalian: Rp30.000'), findsOneWidget);

    await tester.tap(find.byKey(const Key('cash-quick-exact-0')));
    await tester.pump();
    expect(find.text('Kembalian: Rp0'), findsOneWidget);

    // Add split payment row
    await tester.tap(find.byKey(const Key('add-split-payment-btn')));
    await tester.pumpAndSettle();
    await tester.dragUntilVisible(
      find.byKey(const Key('payment-amount-1')),
      find.byType(ListView),
      const Offset(0, -250),
    );
    expect(find.byKey(const Key('payment-amount-1')), findsOneWidget);
  });

  testWidgets('ScannerScreen in priceCheck mode shows all units & prices without auto-adding to cart', (tester) async {
    final h = await _buildHarness(initialOnline: false);
    addTearDown(() async => tester.runAsync(h.dispose));

    await tester.runAsync(() async {
      final db = await h.db.database;
      await db.insert('categories_cache', {
        'id': 'cat-kopi',
        'name': 'Kopi & Minuman',
        'slug': 'kopi-minuman',
        'sort_order': 1,
        'is_active': 1,
        'updated_at': '2026-12-28T00:00:00Z',
      });
      await db.insert('products_cache', {
        'id': 'p-kopi',
        'name': 'Kopi Kapal Api',
        'slug': 'kopi-kapal-api',
        'category_id': 'cat-kopi',
        'stock_mode': 'SHARED',
        'is_active': 1,
        'updated_at': '2026-12-28T00:00:00Z',
      });
      await db.insert('stock_pools_cache', {
        'id': 'sp-kopi',
        'product_id': 'p-kopi',
        'name': 'Stok Utama',
        'base_unit': 'sct',
        'cached_available_qty': '25.000',
        'is_active': 1,
        'updated_at': '2026-12-28T00:00:00Z',
      });
      await db.insert('product_units_cache', {
        'id': 'u-sct',
        'product_id': 'p-kopi',
        'stock_pool_id': 'sp-kopi',
        'name': 'Sachet',
        'unit_symbol': 'sct',
        'deduction_qty': '1.000',
        'sell_price': 2000,
        'allow_fractional_qty': 0,
        'is_active': 1,
        'updated_at': '2026-12-28T00:00:00Z',
      });
      await db.insert('product_units_cache', {
        'id': 'u-rtg',
        'product_id': 'p-kopi',
        'stock_pool_id': 'sp-kopi',
        'name': 'Renteng (isi 10)',
        'unit_symbol': 'rtg',
        'deduction_qty': '10.000',
        'sell_price': 18000,
        'allow_fractional_qty': 0,
        'is_active': 1,
        'updated_at': '2026-12-28T00:00:00Z',
      });
      await db.insert('product_codes_cache', {
        'id': 'code-kopi',
        'product_unit_id': 'u-sct',
        'code_type': 'FACTORY_BARCODE',
        'code': '8991002101111',
        'is_active': 1,
        'updated_at': '2026-12-28T00:00:00Z',
      });
    });

    await tester.pumpWidget(
      h.wrap(const ScannerScreen(enableCamera: false, mode: ScannerMode.priceCheck)),
    );
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const Key('manual-code-input')), '8991002101111');
    await tester.tap(find.byKey(const Key('manual-code-submit')));
    await tester.pump();
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
    await tester.pump();
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
    await tester.pump();

    expect(find.byKey(const Key('scanner-price-check-card')), findsOneWidget);
    expect(find.text('Kopi Kapal Api'), findsOneWidget);
    expect(find.text('Rp2.000'), findsOneWidget);
    expect(find.text('Rp18.000'), findsOneWidget);
    // Does NOT auto-add to cart in priceCheck mode
    expect(h.cartController.items, isEmpty);
  });

  testWidgets('ReceiptScreen renders digital receipt with WITA time, items, payments, and copy button', (tester) async {
    final h = await _buildHarness();
    addTearDown(() async => tester.runAsync(h.dispose));

    final receipt = DigitalReceipt(
      store: const ReceiptStoreInfo(
        storeName: 'Cahaya Maspul',
        address: 'Jl. Poros Enrekang No. 10',
        phone: '08123456789',
        receiptFooter: 'Terima kasih telah berbelanja!',
        timezone: 'Asia/Makassar',
      ),
      sale: const ReceiptSaleInfo(
        id: 'sale-1',
        receiptNumber: 'CM-20261228-0001',
        cashierId: 'u-1',
        deviceId: 'd-1',
        status: 'COMPLETED',
        paymentStatus: 'paid',
        subtotalAmount: 70000,
        discountOverrideTotal: 0,
        totalAmount: 70000,
        completedAt: '2026-12-27T16:30:00.000Z',
      ),
      items: const [
        ReceiptLineItem(
          id: 'si-1',
          productNameSnapshot: 'Beras 5kg',
          unitNameSnapshot: 'Sak',
          qty: DecimalQty.one,
          defaultUnitPrice: 70000,
          finalUnitPrice: 70000,
          isPriceOverridden: false,
          lineSubtotal: 70000,
        ),
      ],
      payments: const [
        ReceiptPaymentLine(
          id: 'pay-1',
          direction: 'IN',
          method: 'CASH',
          status: 'COMPLETED',
          amount: 70000,
          tenderedAmount: 100000,
          changeAmount: 30000,
        ),
      ],
    );

    await tester.pumpWidget(
      h.wrap(ReceiptScreen(saleId: 'sale-1', initialReceipt: receipt)),
    );
    await tester.pumpAndSettle();

    expect(find.text('Cahaya Maspul'), findsOneWidget);
    expect(find.text('CM-20261228-0001'), findsOneWidget);
    expect(find.text('28 Des 2026, 00:30 WITA'), findsOneWidget);
    expect(find.text('Beras 5kg'), findsOneWidget);
    expect(find.text('Rp70.000'), findsWidgets);
    expect(find.text('Rp30.000'), findsOneWidget);
    expect(find.byKey(const Key('copy-receipt-btn')), findsOneWidget);
    // Pastikan tidak ada fitur thermal printer (Fase 5)
    expect(find.textContaining('Bluetooth'), findsNothing);
    expect(find.textContaining('Thermal'), findsNothing);
  });
}
