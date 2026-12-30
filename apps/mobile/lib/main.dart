import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'app.dart';
import 'core/config/app_config.dart';
import 'core/database/pos_database.dart';
import 'core/network/connectivity_service.dart';
import 'core/network/pos_api_client.dart';
import 'core/storage/app_preferences.dart';
import 'core/storage/secure_storage_service.dart';
import 'features/approval/data/owner_approval_repository.dart';
import 'features/auth/data/auth_repository.dart';
import 'features/auth/presentation/auth_controller.dart';
import 'features/cart/data/cart_repository.dart';
import 'features/cart/presentation/cart_controller.dart';
import 'features/catalog/data/catalog_repository.dart';
import 'features/checkout/data/checkout_repository.dart';
import 'features/checkout/presentation/checkout_controller.dart';
import 'features/device/data/device_identity_service.dart';
import 'features/history/data/sales_history_repository.dart';
import 'features/printer/data/bluetooth_printer_driver.dart';
import 'features/printer/data/printer_repository.dart';
import 'features/printer/data/usb_wired_printer_driver.dart';
import 'features/printer/presentation/printer_controller.dart';
import 'features/receipt/data/receipt_repository.dart';
import 'features/shopping_list/data/shopping_list_repository.dart';
import 'features/sync/data/catalog_sync_repository.dart';
import 'features/sync/presentation/sync_controller.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  final sharedPrefs = await SharedPreferences.getInstance();
  final preferences = AppPreferences(sharedPrefs);
  final config = AppConfig.fromEnvironment(overrideBaseUrl: preferences.devApiBaseUrl);

  final secureStorage = AndroidKeystoreStorage();
  final database = PosDatabase();
  final connectivity = ConnectivityService(connectivity: Connectivity());
  await connectivity.init();

  final apiClient = PosApiClient(
    baseUrl: config.apiBaseUrl,
    secureStorage: secureStorage,
    timeout: config.requestTimeout,
  );

  final deviceIdentity = DeviceIdentityService(secureStorage: secureStorage);
  final authRepository = AuthRepository(
    apiClient: apiClient,
    secureStorage: secureStorage,
    deviceIdentity: deviceIdentity,
  );
  final authController = AuthController(
    authRepository: authRepository,
    deviceIdentity: deviceIdentity,
    secureStorage: secureStorage,
    apiClient: apiClient,
  );

  final syncRepository = CatalogSyncRepository(apiClient: apiClient, database: database);
  final syncController = SyncController(
    syncRepository: syncRepository,
    connectivity: connectivity,
    preferences: preferences,
  );

  final catalogRepository = CatalogRepository(database: database, apiClient: apiClient);
  final cartRepository = CartRepository(database: database, apiClient: apiClient);
  final cartController = CartController(cartRepository: cartRepository);

  final ownerApprovalRepository = OwnerApprovalRepository(apiClient: apiClient);
  final checkoutRepository = CheckoutRepository(database: database, apiClient: apiClient);
  final checkoutController = CheckoutController(
    checkoutRepository: checkoutRepository,
    cartController: cartController,
    connectivity: connectivity,
  );

  final receiptRepository = ReceiptRepository(apiClient: apiClient);
  final salesHistoryRepository = SalesHistoryRepository(apiClient: apiClient);
  final shoppingListRepository = ShoppingListRepository(database: database, apiClient: apiClient);

  final printerRepository = PrinterRepository(database: database);
  final printerController = PrinterController(
    repository: printerRepository,
    bluetoothDriver: AccessGoBluetoothDriver(),
    usbDriver: EpposUsbWiredDriver(),
  );

  await Future.wait([
    authController.bootstrap(),
    syncController.initFromLocal(),
    cartController.loadDraft(),
    checkoutController.loadPendingCheckout(),
    printerController.initialize(),
  ]);

  runApp(
    CahayaMaspulPosApp(
      config: config,
      apiClient: apiClient,
      connectivity: connectivity,
      authController: authController,
      syncController: syncController,
      catalogRepository: catalogRepository,
      cartController: cartController,
      ownerApprovalRepository: ownerApprovalRepository,
      checkoutController: checkoutController,
      receiptRepository: receiptRepository,
      salesHistoryRepository: salesHistoryRepository,
      shoppingListRepository: shoppingListRepository,
      printerController: printerController,
      preferences: preferences,
    ),
  );
}
