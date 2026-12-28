import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/network/connectivity_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../auth/presentation/auth_controller.dart';

/// Layar `POS_PENDING` saat perangkat HP kasir baru didaftarkan dan menunggu
/// persetujuan Owner melalui website admin.
class PendingDeviceScreen extends StatelessWidget {
  const PendingDeviceScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final connectivity = context.watch<ConnectivityService>();
    final session = auth.session;
    final device = session?.device;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Menunggu Persetujuan Owner'),
        actions: [
          IconButton(
            onPressed: auth.isBusy ? null : () => auth.logout(),
            icon: const Icon(Icons.logout),
            tooltip: 'Keluar',
          ),
        ],
      ),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Card(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Icon(
                        Icons.hourglass_top_rounded,
                        size: 56,
                        color: AppColors.warning,
                      ),
                      const SizedBox(height: 14),
                      const Text(
                        'Perangkat Menunggu Aktivasi Owner',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 19,
                          fontWeight: FontWeight.w800,
                          color: AppColors.ink,
                        ),
                      ),
                      const SizedBox(height: 8),
                      const Text(
                        'Minta Owner membuka Website Admin → Perangkat POS lalu klik "Aktifkan" pada perangkat ini. Fitur kasir akan terbuka otomatis setelah disetujui.',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 13, color: AppColors.inkSoft, height: 1.45),
                      ),
                      const SizedBox(height: 20),
                      _InfoRow(
                        label: 'Akun',
                        value: session != null
                            ? '${session.user.fullName} (@${session.user.username})'
                            : '—',
                      ),
                      _InfoRow(label: 'Nama Perangkat', value: device?.name ?? '—'),
                      _InfoRow(
                        label: 'UUID Perangkat',
                        value: device?.deviceIdentifier ??
                            auth.deviceMetadata?.deviceIdentifier ??
                            '—',
                        monospace: true,
                      ),
                      _InfoRow(label: 'Status Perangkat', value: device?.status ?? 'PENDING'),
                      _InfoRow(
                        label: 'Koneksi Internet',
                        value: connectivity.isOnline ? 'Online' : 'Offline',
                      ),
                      if (auth.errorMessage != null) ...[
                        const SizedBox(height: 12),
                        Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: AppColors.dangerBg,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Text(
                            auth.errorMessage!,
                            style: const TextStyle(fontSize: 12, color: AppColors.danger),
                          ),
                        ),
                      ],
                      const SizedBox(height: 20),
                      ElevatedButton.icon(
                        key: const Key('check-enrollment-btn'),
                        onPressed: auth.isBusy
                            ? null
                            : () => auth.checkEnrollmentAndUpgrade(silent: false),
                        icon: auth.isBusy
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : const Icon(Icons.refresh),
                        label: const Text('Periksa Status Aktivasi'),
                      ),
                      const SizedBox(height: 10),
                      OutlinedButton.icon(
                        onPressed: auth.isBusy ? null : () => auth.logout(),
                        icon: const Icon(Icons.logout),
                        label: const Text('Keluar / Ganti Akun'),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.label, required this.value, this.monospace = false});

  final String label;
  final String value;
  final bool monospace;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 126,
            child: Text(
              label,
              style: const TextStyle(fontSize: 12, color: AppColors.muted),
            ),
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
