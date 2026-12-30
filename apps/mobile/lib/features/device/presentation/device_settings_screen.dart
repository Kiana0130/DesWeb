import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/network/connectivity_service.dart';
import '../../../core/network/pos_api_client.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/formatters.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../guide/presentation/guide_screen.dart';
import '../../owner_tools/data/owner_catalog_repository.dart';
import '../../owner_tools/presentation/quick_add_product_screen.dart';
import '../../owner_tools/presentation/quick_price_stock_screen.dart';
import '../../printer/presentation/printer_controller.dart';
import '../../printer/presentation/printer_management_screen.dart';
import '../../sync/presentation/sync_controller.dart';

class DeviceSettingsScreen extends StatefulWidget {
  const DeviceSettingsScreen({super.key});

  @override
  State<DeviceSettingsScreen> createState() => _DeviceSettingsScreenState();
}

class _DeviceSettingsScreenState extends State<DeviceSettingsScreen> {
  OwnerTodaySummary? _todaySummary;
  bool _loadingSummary = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final isOwner = context.read<AuthController>().session?.user.isOwner == true;
      if (isOwner) _loadOwnerSummary();
    });
  }

  Future<void> _loadOwnerSummary() async {
    if (_loadingSummary) return;
    setState(() => _loadingSummary = true);
    try {
      final repo = OwnerCatalogRepository(apiClient: context.read<PosApiClient>());
      final summary = await repo.getTodaySummary();
      if (!mounted) return;
      setState(() => _todaySummary = summary);
    } catch (_) {
      // Abaikan bila offline; kasir tetap bisa memakai aplikasi
    } finally {
      if (mounted) setState(() => _loadingSummary = false);
    }
  }

  Future<void> _confirmLogout(BuildContext context) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Keluar dari POS?'),
        content: const Text(
          'Sesi aktif akan diakhiri di server. Draft keranjang lokal tetap aman dan UUID perangkat tidak akan berubah.',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Batal')),
          FilledButton(onPressed: () => Navigator.of(ctx).pop(true), child: const Text('Ya, Keluar')),
        ],
      ),
    );
    if (confirmed == true && context.mounted) {
      await context.read<AuthController>().logout();
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final sync = context.watch<SyncController>();
    final conn = context.watch<ConnectivityService>();
    final printerCtrl = context.watch<PrinterController?>();
    final apiClient = context.read<PosApiClient>();
    final isOwner = auth.session?.user.isOwner == true;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        if (isOwner) ...[
          Card(
            key: const Key('owner-store-tools-card'),
            color: AppColors.mintBg,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
              side: const BorderSide(color: AppColors.brand),
            ),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text(
                        'Kelola Toko (Khusus Owner)',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                          color: AppColors.forest,
                        ),
                      ),
                      IconButton(
                        onPressed: _loadingSummary ? null : _loadOwnerSummary,
                        icon: const Icon(Icons.refresh, size: 18),
                        tooltip: 'Muat ulang ringkasan hari ini',
                      ),
                    ],
                  ),
                  if (_todaySummary != null) ...[
                    const SizedBox(height: 6),
                    _SettingTile(
                      label: 'Omzet Bersih Hari Ini',
                      value: PosFormatters.rupiah(_todaySummary!.netSalesAfterCorrections),
                    ),
                    _SettingTile(
                      label: 'Transaksi / Stok Menipis',
                      value:
                          '${_todaySummary!.transactionCount} trx · ${_todaySummary!.lowStockCount} stok menipis',
                    ),
                  ],
                  const SizedBox(height: 10),
                  FilledButton.icon(
                    key: const Key('owner-open-quick-add-btn'),
                    onPressed: () {
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => const QuickAddProductScreen(),
                        ),
                      );
                    },
                    icon: const Icon(Icons.add_box_outlined),
                    label: const Text('Scan / Tambah Barang Baru'),
                  ),
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                    key: const Key('owner-open-quick-price-stock-btn'),
                    onPressed: () {
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => const QuickPriceStockScreen(),
                        ),
                      );
                    },
                    icon: const Icon(Icons.edit_note),
                    label: const Text('Ubah Harga & Tambah Stok'),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
        ],
        Card(
          child: ListTile(
            leading: const Icon(Icons.menu_book_outlined, color: AppColors.forest),
            title: const Text('Panduan & Tutorial Toko', style: AppText.cardTitle),
            subtitle: const Text(
              'Cara isi stok, hitung rak/dus, kategori telur, daftar belanja & printer.',
              style: AppText.caption,
            ),
            trailing: const Icon(Icons.chevron_right),
            onTap: () {
              Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const GuideScreen()),
              );
            },
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Akun & Perangkat POS',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 12),
                _SettingTile(
                  label: 'Pengguna',
                  value: auth.session != null
                      ? '${auth.session!.user.fullName} (@${auth.session!.user.username})'
                      : '—',
                ),
                _SettingTile(label: 'Peran', value: auth.session?.user.role ?? '—'),
                _SettingTile(label: 'Perangkat', value: auth.session?.device?.name ?? '—'),
                _SettingTile(label: 'Status', value: auth.session?.device?.status ?? '—'),
                _SettingTile(
                  label: 'UUID Keystore',
                  value: auth.deviceMetadata?.deviceIdentifier ?? '—',
                  monospace: true,
                ),
                _SettingTile(
                  label: 'OS / Versi App',
                  value:
                      '${auth.deviceMetadata?.osVersion ?? 'Android 10+'} · v${auth.deviceMetadata?.appVersion ?? '1.0.0'}',
                ),
                _SettingTile(
                  label: 'Server API',
                  value: apiClient.baseUrl,
                  monospace: true,
                ),
                _SettingTile(
                  label: 'Standar Perangkat',
                  value: 'Android 10+ (API 29) · RAM ≥ 4 GB (OPEN-05)',
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Sinkronisasi Katalog SQLite',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 10),
                _SettingTile(
                  label: 'Status Jaringan',
                  value: conn.isOnline ? 'Online' : 'Offline',
                ),
                _SettingTile(
                  label: 'Sync Terakhir',
                  value: PosFormatters.witaDateTime(sync.lastSyncAt),
                ),
                _SettingTile(
                  label: 'Batas Diskon Kasir',
                  value: '${sync.maxCashierDiscountPct}% (hanya jika > modal)',
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: sync.isSyncing ? null : () => sync.syncNow(),
                        icon: const Icon(Icons.sync),
                        label: const Text('Delta Sync'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: sync.isSyncing ? null : () => sync.syncNow(forceFull: true),
                        icon: const Icon(Icons.cloud_download_outlined),
                        label: const Text('Full Resync'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        if (printerCtrl != null) ...[
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Printer Thermal (OPEN-06)',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 10),
                  _SettingTile(
                    label: 'Printer Aktif',
                    value: printerCtrl.activeProfile?.name ?? 'Belum dipilih',
                  ),
                  _SettingTile(
                    label: 'Koneksi / Kertas',
                    value: printerCtrl.activeProfile != null
                        ? '${printerCtrl.activeProfile!.connectionType.label} · ${printerCtrl.activeProfile!.paperWidth.millimeters} mm'
                        : 'AccessGO (Bluetooth) / EPPOS (Kabel USB)',
                  ),
                  _SettingTile(
                    label: 'Tersimpan',
                    value: '${printerCtrl.profiles.length} profil printer',
                  ),
                  const SizedBox(height: 10),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton.icon(
                      key: const Key('settings-manage-printers-btn'),
                      onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => const PrinterManagementScreen(),
                          ),
                        );
                      },
                      icon: const Icon(Icons.print),
                      label: const Text('Kelola Printer Thermal'),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
        ],
        const SizedBox(height: 4),
        OutlinedButton.icon(
          key: const Key('settings-logout-btn'),
          onPressed: auth.isBusy ? null : () => _confirmLogout(context),
          style: OutlinedButton.styleFrom(
            foregroundColor: AppColors.danger,
            side: const BorderSide(color: AppColors.danger),
          ),
          icon: const Icon(Icons.logout),
          label: const Text('Keluar dari Sesi POS'),
        ),
      ],
    );
  }
}

class _SettingTile extends StatelessWidget {
  const _SettingTile({required this.label, required this.value, this.monospace = false});

  final String label;
  final String value;
  final bool monospace;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 124,
            child: Text(label, style: const TextStyle(fontSize: 12, color: AppColors.muted)),
          ),
          Expanded(
            child: Text(
              value,
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w700,
                color: AppColors.ink,
                fontFamily: monospace ? 'monospace' : null,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
