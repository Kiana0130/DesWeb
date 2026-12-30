import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/network/connectivity_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/theme/ui_feedback.dart';
import '../../../core/utils/formatters.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../cart/presentation/cart_controller.dart';
import '../../cart/presentation/cart_screen.dart';
import '../../checkout/presentation/checkout_controller.dart';
import '../../checkout/presentation/checkout_screen.dart';
import '../../device/presentation/device_settings_screen.dart';
import '../../guide/presentation/guide_screen.dart';
import '../../history/presentation/sales_history_screen.dart';
import '../../owner_tools/presentation/quick_add_product_screen.dart';
import '../../printer/presentation/printer_controller.dart';
import '../../scanner/presentation/scanner_screen.dart';
import '../../shopping_list/data/shopping_list_repository.dart';
import '../../shopping_list/presentation/shopping_list_screen.dart';
import '../../sync/presentation/sync_controller.dart';
import 'catalog_screen.dart';

/// Halaman utama POS (Dashboard Kasir + Navigasi Bawah 4 Tab: Katalog, Keranjang, Riwayat, Perangkat).
class PosHomeScreen extends StatefulWidget {
  const PosHomeScreen({super.key, this.autoSyncOnMount = true});

  final bool autoSyncOnMount;

  @override
  State<PosHomeScreen> createState() => _PosHomeScreenState();
}

class _PosHomeScreenState extends State<PosHomeScreen> with WidgetsBindingObserver {
  int _tabIndex = 0;
  final ValueNotifier<int> _historyRefreshTrigger = ValueNotifier<int>(0);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    if (widget.autoSyncOnMount) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        context.read<SyncController>().syncNow();
        context.read<CheckoutController>().loadPendingCheckout();
      });
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _historyRefreshTrigger.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) {
      context.read<CheckoutController>().loadPendingCheckout();
      context.read<PrinterController?>()?.initialize();
    }
  }

  void _openPriceScanner() {
    final hasShoppingTab = context.read<ShoppingListRepository?>() != null;
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ScannerScreen(
          mode: ScannerMode.priceCheck,
          onGoToCart: () => setState(() => _tabIndex = hasShoppingTab ? 2 : 1),
        ),
      ),
    );
  }

  void _openCashierScanner() {
    final hasShoppingTab = context.read<ShoppingListRepository?>() != null;
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ScannerScreen(
          mode: ScannerMode.cashier,
          onGoToCart: () => setState(() => _tabIndex = hasShoppingTab ? 2 : 1),
        ),
      ),
    );
  }

  Future<void> _openQuickAddProduct() async {
    await Navigator.of(context).push<bool>(
      MaterialPageRoute<bool>(builder: (_) => const QuickAddProductScreen()),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final conn = context.watch<ConnectivityService>();
    final cart = context.watch<CartController>();
    final checkout = context.watch<CheckoutController>();
    final isOwner = auth.session?.user.isOwner == true;
    final hasShoppingTab = context.read<ShoppingListRepository?>() != null;

    final titles = [
      'Cek Harga · Cahaya Maspul',
      if (hasShoppingTab) 'Belanja Kulakan',
      'Kasir & Keranjang',
      'Riwayat Transaksi',
      isOwner ? 'Kelola Toko & Perangkat' : 'Perangkat & Akun',
    ];

    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(titles[_tabIndex]),
            Text(
              '${auth.session?.user.fullName ?? 'Kasir'} · ${conn.isOnline ? 'Online' : 'Offline'}',
              style: const TextStyle(fontSize: 12, color: Colors.white70, fontWeight: FontWeight.w500),
            ),
          ],
        ),
        actions: [
          IconButton(
            onPressed: () {
              PosHaptics.tap();
              Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const GuideScreen()),
              );
            },
            icon: const Icon(Icons.help_outline),
            tooltip: 'Panduan & Tutorial',
          ),
          IconButton(
            onPressed: () {
              PosHaptics.tap();
              _openCashierScanner();
            },
            icon: const Icon(Icons.qr_code_scanner),
            tooltip: 'Scan Kasir Cepat',
          ),
        ],
      ),
      body: Column(
        children: [
          if (conn.isOffline)
            Container(
              key: const Key('global-offline-banner'),
              width: double.infinity,
              color: AppColors.creamBg,
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.md,
                vertical: AppSpacing.xs,
              ),
              child: const Row(
                children: [
                  Icon(Icons.wifi_off, size: 16, color: AppColors.warning),
                  SizedBox(width: AppSpacing.xs),
                  Expanded(
                    child: Text(
                      'Offline · Menampilkan cache lokal. Checkout terkunci hingga online.',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: AppColors.warning,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          if (checkout.hasPendingCheckout)
            Material(
              color: AppColors.dangerBg,
              child: InkWell(
                onTap: () {
                  PosHaptics.tap();
                  Navigator.of(context).push(
                    MaterialPageRoute<void>(builder: (_) => const CheckoutScreen()),
                  );
                },
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.md,
                    vertical: AppSpacing.sm,
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.warning_amber_rounded, color: AppColors.danger, size: 20),
                      const SizedBox(width: AppSpacing.xs),
                      Expanded(
                        child: Text(
                          'Ada checkout pending (${PosFormatters.rupiah(checkout.pendingCheckout!.totalAmount)}). Ketuk untuk memulihkan.',
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: AppColors.danger,
                          ),
                        ),
                      ),
                      const Icon(Icons.chevron_right, color: AppColors.danger),
                    ],
                  ),
                ),
              ),
            ),
          Expanded(
            child: IndexedStack(
              index: _tabIndex,
              children: [
                CatalogScreen(
                  onOpenPriceScanner: _openPriceScanner,
                  onOpenCashierScanner: _openCashierScanner,
                  onOpenQuickAddProduct: isOwner ? _openQuickAddProduct : null,
                ),
                if (hasShoppingTab) const ShoppingListScreen(),
                const CartScreen(),
                SalesHistoryScreen(refreshTrigger: _historyRefreshTrigger),
                const DeviceSettingsScreen(),
              ],
            ),
          ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (idx) {
          if (idx != _tabIndex) {
            PosHaptics.tap();
            setState(() => _tabIndex = idx);
            final historyTabIdx = hasShoppingTab ? 3 : 2;
            if (idx == historyTabIdx) {
              _historyRefreshTrigger.value += 1;
            }
          }
        },
        destinations: [
          const NavigationDestination(
            icon: Icon(Icons.sell_outlined),
            selectedIcon: Icon(Icons.sell),
            label: 'Cek Harga',
          ),
          if (hasShoppingTab)
            const NavigationDestination(
              icon: Icon(Icons.shopping_basket_outlined),
              selectedIcon: Icon(Icons.shopping_basket),
              label: 'Belanja',
            ),
          NavigationDestination(
            icon: Badge(
              isLabelVisible: cart.lineCount > 0,
              label: Text('${cart.lineCount}'),
              child: const Icon(Icons.shopping_cart_outlined),
            ),
            selectedIcon: Badge(
              isLabelVisible: cart.lineCount > 0,
              label: Text('${cart.lineCount}'),
              child: const Icon(Icons.shopping_cart),
            ),
            label: 'Kasir',
          ),
          const NavigationDestination(
            icon: Icon(Icons.receipt_long_outlined),
            selectedIcon: Icon(Icons.receipt_long),
            label: 'Riwayat',
          ),
          NavigationDestination(
            icon: Icon(isOwner ? Icons.store_outlined : Icons.smartphone_outlined),
            selectedIcon: Icon(isOwner ? Icons.store : Icons.smartphone),
            label: isOwner ? 'Toko' : 'Perangkat',
          ),
        ],
      ),
    );
  }
}
