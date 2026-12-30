import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import 'core/config/app_config.dart';
import 'core/network/connectivity_service.dart';
import 'core/network/pos_api_client.dart';
import 'core/storage/app_preferences.dart';
import 'core/theme/app_theme.dart';
import 'features/approval/data/owner_approval_repository.dart';
import 'features/auth/presentation/auth_controller.dart';
import 'features/auth/presentation/login_screen.dart';
import 'features/cart/presentation/cart_controller.dart';
import 'features/catalog/data/catalog_repository.dart';
import 'features/catalog/presentation/pos_home_screen.dart';
import 'features/checkout/presentation/checkout_controller.dart';
import 'features/device/presentation/pending_device_screen.dart';
import 'features/history/data/sales_history_repository.dart';
import 'features/printer/presentation/printer_controller.dart';
import 'features/receipt/data/receipt_repository.dart';
import 'features/shopping_list/data/shopping_list_repository.dart';
import 'features/sync/presentation/sync_controller.dart';

class CahayaMaspulPosApp extends StatelessWidget {
  const CahayaMaspulPosApp({
    super.key,
    required this.config,
    required this.apiClient,
    required this.connectivity,
    required this.authController,
    required this.syncController,
    required this.catalogRepository,
    required this.cartController,
    required this.ownerApprovalRepository,
    required this.checkoutController,
    required this.receiptRepository,
    required this.salesHistoryRepository,
    this.shoppingListRepository,
    this.printerController,
    this.preferences,
  });

  final AppConfig config;
  final PosApiClient apiClient;
  final ConnectivityService connectivity;
  final AuthController authController;
  final SyncController syncController;
  final CatalogRepository catalogRepository;
  final CartController cartController;
  final OwnerApprovalRepository ownerApprovalRepository;
  final CheckoutController checkoutController;
  final ReceiptRepository receiptRepository;
  final SalesHistoryRepository salesHistoryRepository;
  final ShoppingListRepository? shoppingListRepository;
  final PrinterController? printerController;
  final AppPreferences? preferences;

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        Provider<AppConfig>.value(value: config),
        Provider<PosApiClient>.value(value: apiClient),
        Provider<AppPreferences?>.value(value: preferences),
        Provider<CatalogRepository>.value(value: catalogRepository),
        Provider<OwnerApprovalRepository>.value(value: ownerApprovalRepository),
        Provider<ReceiptRepository>.value(value: receiptRepository),
        Provider<SalesHistoryRepository>.value(value: salesHistoryRepository),
        if (shoppingListRepository != null)
          Provider<ShoppingListRepository>.value(value: shoppingListRepository!),
        ChangeNotifierProvider<ConnectivityService>.value(value: connectivity),
        ChangeNotifierProvider<AuthController>.value(value: authController),
        ChangeNotifierProvider<SyncController>.value(value: syncController),
        ChangeNotifierProvider<CartController>.value(value: cartController),
        ChangeNotifierProvider<CheckoutController>.value(value: checkoutController),
        if (printerController != null)
          ChangeNotifierProvider<PrinterController>.value(value: printerController!),
      ],
      child: MaterialApp(
        title: 'Cahaya Maspul POS',
        debugShowCheckedModeBanner: false,
        theme: buildAppTheme(),
        home: const _RootGate(),
      ),
    );
  }
}

class _RootGate extends StatelessWidget {
  const _RootGate();

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    switch (auth.state) {
      case AuthFlowState.initializing:
        return const Scaffold(
          backgroundColor: AppColors.mintBg,
          body: Center(child: CircularProgressIndicator()),
        );
      case AuthFlowState.unauthenticated:
      case AuthFlowState.revoked:
        return const LoginScreen();
      case AuthFlowState.pendingApproval:
        return const PendingDeviceScreen();
      case AuthFlowState.active:
        return const PosHomeScreen();
    }
  }
}
