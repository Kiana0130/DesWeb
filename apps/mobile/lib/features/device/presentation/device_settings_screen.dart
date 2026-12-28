import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/network/connectivity_service.dart';
import '../../../core/network/pos_api_client.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/formatters.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../printer/presentation/printer_controller.dart';
import '../../printer/presentation/printer_management_screen.dart';
import '../../sync/presentation/sync_controller.dart';

class DeviceSettingsScreen extends StatelessWidget {
  const DeviceSettingsScreen({super.key});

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

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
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
