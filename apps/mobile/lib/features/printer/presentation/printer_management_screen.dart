import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/utils/formatters.dart';
import '../domain/printer_models.dart';
import 'printer_controller.dart';

/// Halaman Manajemen Printer Thermal Cahaya Maspul (OPEN-06).
///
/// Mendukung dua printer eksisting sekaligus tanpa perlu login ulang saat ganti printer:
/// - AccessGO (oranye) via Bluetooth Classic SPP
/// - EPPOS (hitam/biru) via kabel / Android USB Host (OTG)
/// Lebar kertas 58 mm / 80 mm dapat dikonfigurasi independen per profil printer.
class PrinterManagementScreen extends StatefulWidget {
  const PrinterManagementScreen({super.key});

  @override
  State<PrinterManagementScreen> createState() => _PrinterManagementScreenState();
}

class _PrinterManagementScreenState extends State<PrinterManagementScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        context.read<PrinterController>().reload();
      }
    });
  }

  Future<void> _openAddBluetoothDialog() async {
    final ctrl = context.read<PrinterController>();
    await ctrl.scanBluetoothDevices();
    if (!mounted) return;
    await _openPrinterEditorDialog(
      connectionType: PrinterConnectionType.bluetooth,
      preset: PrinterVendorPreset.accessGoBluetooth,
      discovered: ctrl.discoveredBluetooth,
    );
  }

  Future<void> _openAddUsbDialog() async {
    final ctrl = context.read<PrinterController>();
    await ctrl.scanUsbDevices();
    if (!mounted) return;
    await _openPrinterEditorDialog(
      connectionType: PrinterConnectionType.usbWired,
      preset: PrinterVendorPreset.epposWired,
      discovered: ctrl.discoveredUsb,
    );
  }

  Future<void> _openPrinterEditorDialog({
    PrinterProfile? existing,
    required PrinterConnectionType connectionType,
    required PrinterVendorPreset preset,
    List<PrinterDevice> discovered = const [],
  }) async {
    final isBt = connectionType == PrinterConnectionType.bluetooth;
    final nameCtrl = TextEditingController(
      text: existing?.name ??
          (isBt ? 'AccessGO Oranye (Bluetooth)' : 'EPPOS Kabel (USB OTG)'),
    );
    final addressCtrl = TextEditingController(text: existing?.deviceAddress ?? '');
    int? selectedVid = existing?.usbVendorId;
    int? selectedPid = existing?.usbProductId;
    String? deviceLabel = existing?.deviceLabel;
    PaperWidthMm paperWidth = existing?.paperWidth ?? PaperWidthMm.mm58;
    int charsPerLine = existing?.charsPerLine ?? paperWidth.defaultCharsPerLine;
    int feedLines = existing?.feedLines ?? 3;
    bool supportsCut =
        existing?.capabilities.supportsCut ?? PrinterCapabilities.forPreset(preset).supportsCut;
    bool makeActive = existing?.isActive ?? false;
    String? formError;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text(
            existing != null
                ? 'Ubah Profil Printer'
                : (isBt ? 'Tambah Printer Bluetooth (AccessGO)' : 'Tambah Printer Kabel / USB (EPPOS)'),
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (discovered.isNotEmpty) ...[
                  Text(
                    isBt ? 'Perangkat Bluetooth Terdeteksi:' : 'Perangkat USB OTG Terdeteksi:',
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 6),
                  ...discovered.map(
                    (d) => Card(
                      margin: const EdgeInsets.only(bottom: 6),
                      child: ListTile(
                        dense: true,
                        leading: Icon(isBt ? Icons.bluetooth : Icons.usb, color: AppColors.brand),
                        title: Text(d.displayName, style: const TextStyle(fontSize: 13)),
                        subtitle: Text(
                          '${d.address}${d.vendorHint != null ? ' · ${d.vendorHint}' : ''}',
                          style: const TextStyle(fontSize: 11, fontFamily: 'monospace'),
                        ),
                        onTap: () {
                          setDialogState(() {
                            addressCtrl.text = d.address;
                            deviceLabel = d.displayName;
                            selectedVid = d.usbVendorId;
                            selectedPid = d.usbProductId;
                            if (nameCtrl.text.trim().isEmpty) {
                              nameCtrl.text = d.displayName;
                            }
                          });
                        },
                      ),
                    ),
                  ),
                  const SizedBox(height: 8),
                ] else if (existing == null) ...[
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppColors.creamBg,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: AppColors.creamBorder),
                    ),
                    child: Text(
                      isBt
                          ? 'Belum ada perangkat terdeteksi otomatis. Pasangkan printer AccessGO di Pengaturan Bluetooth Android, atau masukkan alamat MAC secara manual.'
                          : 'Belum ada perangkat USB terdeteksi. Hubungkan printer EPPOS ke port HP melalui kabel USB OTG (Android USB Host), atau isi identitas USB manual.',
                      style: const TextStyle(fontSize: 11, color: AppColors.inkSoft),
                    ),
                  ),
                  const SizedBox(height: 10),
                ],
                TextField(
                  key: const Key('printer-name-input'),
                  controller: nameCtrl,
                  decoration: const InputDecoration(labelText: 'Nama Profil Printer'),
                ),
                const SizedBox(height: 10),
                TextField(
                  key: const Key('printer-address-input'),
                  controller: addressCtrl,
                  decoration: InputDecoration(
                    labelText: isBt ? 'Alamat MAC Bluetooth' : 'Identitas Perangkat USB (VID:PID / Path)',
                    hintText: isBt ? 'Contoh: 66:22:11:AA:BB:CC' : 'Contoh: 1155:22304:/dev/bus/usb/001/002',
                  ),
                ),
                const SizedBox(height: 12),
                const Text(
                  'Lebar Kertas Thermal (konfigurasi per printer)',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 6),
                SegmentedButton<PaperWidthMm>(
                  key: const Key('printer-paper-width-selector'),
                  segments: const [
                    ButtonSegment(value: PaperWidthMm.mm58, label: Text('58 mm')),
                    ButtonSegment(value: PaperWidthMm.mm80, label: Text('80 mm')),
                  ],
                  selected: {paperWidth},
                  onSelectionChanged: (selected) {
                    setDialogState(() {
                      paperWidth = selected.first;
                      charsPerLine = paperWidth.defaultCharsPerLine;
                    });
                  },
                ),
                const SizedBox(height: 8),
                Text(
                  'Kolom karakter: $charsPerLine karakter/baris · Feed akhir: $feedLines baris',
                  style: const TextStyle(fontSize: 11, color: AppColors.muted),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Dukung Potong Kertas (Auto-Cut)', style: TextStyle(fontSize: 13)),
                  value: supportsCut,
                  onChanged: (v) => setDialogState(() => supportsCut = v),
                ),
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Jadikan printer aktif sekarang', style: TextStyle(fontSize: 13)),
                  value: makeActive,
                  onChanged: (v) => setDialogState(() => makeActive = v ?? false),
                ),
                if (formError != null) ...[
                  const SizedBox(height: 6),
                  Text(formError!, style: const TextStyle(color: AppColors.danger, fontSize: 12)),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Batal')),
            FilledButton(
              key: const Key('printer-save-btn'),
              onPressed: () async {
                if (nameCtrl.text.trim().isEmpty) {
                  setDialogState(() => formError = 'Nama printer wajib diisi.');
                  return;
                }
                if (addressCtrl.text.trim().isEmpty) {
                  setDialogState(() => formError = 'Alamat/identitas perangkat wajib diisi.');
                  return;
                }
                await context.read<PrinterController>().savePrinter(
                      existingId: existing?.id,
                      name: nameCtrl.text,
                      vendorPreset: preset,
                      connectionType: connectionType,
                      deviceAddress: addressCtrl.text,
                      deviceLabel: deviceLabel,
                      usbVendorId: selectedVid,
                      usbProductId: selectedPid,
                      paperWidth: paperWidth,
                      customCharsPerLine: charsPerLine,
                      feedLines: feedLines,
                      supportsCut: supportsCut,
                      makeActive: makeActive,
                    );
                if (ctx.mounted) Navigator.of(ctx).pop();
              },
              child: const Text('Simpan Printer'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _confirmDelete(PrinterProfile profile) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Hapus Profil Printer?'),
        content: Text('Hapus "${profile.name}" dari daftar printer tersimpan?'),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Batal')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Hapus'),
          ),
        ],
      ),
    );
    if (ok == true && mounted) {
      await context.read<PrinterController>().deletePrinter(profile.id);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ctrl = context.watch<PrinterController>();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Pengaturan Printer Thermal'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'Tambah Printer Thermal (OPEN-06)',
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Simpan AccessGO (Bluetooth) dan EPPOS (Kabel / USB OTG) secara bersamaan. Kasir dapat mengganti printer aktif kapan saja tanpa login ulang.',
                    style: TextStyle(fontSize: 12, color: AppColors.muted),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: FilledButton.icon(
                          key: const Key('add-bluetooth-printer-btn'),
                          onPressed: ctrl.isScanning ? null : _openAddBluetoothDialog,
                          icon: const Icon(Icons.bluetooth_searching),
                          label: const Text('Bluetooth (AccessGO)'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: OutlinedButton.icon(
                          key: const Key('add-usb-printer-btn'),
                          onPressed: ctrl.isScanning ? null : _openAddUsbDialog,
                          icon: const Icon(Icons.usb),
                          label: const Text('Kabel / USB (EPPOS)'),
                        ),
                      ),
                    ],
                  ),
                  if (ctrl.isScanning) ...[
                    const SizedBox(height: 10),
                    const LinearProgressIndicator(),
                  ],
                ],
              ),
            ),
          ),
          if (ctrl.statusMessage != null) ...[
            const SizedBox(height: 10),
            Container(
              key: const Key('printer-status-banner'),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.mintSoft,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                ctrl.statusMessage!,
                style: const TextStyle(color: AppColors.forest, fontSize: 12, fontWeight: FontWeight.w600),
              ),
            ),
          ],
          if (ctrl.errorMessage != null) ...[
            const SizedBox(height: 10),
            Container(
              key: const Key('printer-error-banner'),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.dangerBg,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                ctrl.errorMessage!,
                style: const TextStyle(color: AppColors.danger, fontSize: 12, fontWeight: FontWeight.w600),
              ),
            ),
          ],
          const SizedBox(height: 14),
          const Text(
            'Printer Tersimpan',
            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 8),
          if (ctrl.profiles.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(20),
                child: Text(
                  'Belum ada printer tersimpan. Transaksi POS tetap dapat berjalan dengan struk digital meski printer belum dikonfigurasi.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 13, color: AppColors.muted),
                ),
              ),
            )
          else
            ...ctrl.profiles.map((p) => _PrinterProfileCard(
                  profile: p,
                  busy: ctrl.isBusy,
                  onSelectActive: () => ctrl.selectActivePrinter(p.id),
                  onEdit: () => _openPrinterEditorDialog(
                    existing: p,
                    connectionType: p.connectionType,
                    preset: p.vendorPreset,
                  ),
                  onTestConnection: () => ctrl.testConnection(p),
                  onTestPrint: () => ctrl.printTestReceipt(p),
                  onDelete: () => _confirmDelete(p),
                )),
          const SizedBox(height: 16),
          const Text(
            'Riwayat Pekerjaan Cetak Terakhir',
            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 8),
          if (ctrl.recentJobs.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(16),
                child: Text(
                  'Belum ada riwayat cetak.',
                  style: TextStyle(fontSize: 12, color: AppColors.muted),
                ),
              ),
            )
          else
            Card(
              child: Column(
                children: ctrl.recentJobs.take(10).map((job) {
                  final color = switch (job.status) {
                    PrintJobStatus.success => AppColors.brandDark,
                    PrintJobStatus.unknown => AppColors.warning,
                    PrintJobStatus.failed => AppColors.danger,
                    _ => AppColors.muted,
                  };
                  return ListTile(
                    dense: true,
                    title: Text(
                      '${job.isTestPrint ? '[TEST] ' : ''}${job.receiptNumber}${job.isReprint ? ' (Cetak Ulang)' : ''}',
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                    ),
                    subtitle: Text(
                      '${job.printerNameSnapshot} · ${job.paperWidth.millimeters} mm · ${PosFormatters.witaDateTime(job.createdAt)}'
                      '${job.errorMessage != null ? '\n${job.errorMessage}' : ''}',
                      style: const TextStyle(fontSize: 11),
                    ),
                    trailing: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                      decoration: BoxDecoration(
                        color: color.withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        job.status.code,
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w800,
                          color: color,
                        ),
                      ),
                    ),
                  );
                }).toList(),
              ),
            ),
        ],
      ),
    );
  }
}

class _PrinterProfileCard extends StatelessWidget {
  const _PrinterProfileCard({
    required this.profile,
    required this.busy,
    required this.onSelectActive,
    required this.onEdit,
    required this.onTestConnection,
    required this.onTestPrint,
    required this.onDelete,
  });

  final PrinterProfile profile;
  final bool busy;
  final VoidCallback onSelectActive;
  final VoidCallback onEdit;
  final VoidCallback onTestConnection;
  final VoidCallback onTestPrint;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final isBt = profile.connectionType == PrinterConnectionType.bluetooth;
    final statusColor = switch (profile.lastConnectionStatus) {
      PrinterConnectionStatus.connected => AppColors.brandDark,
      PrinterConnectionStatus.error => AppColors.danger,
      _ => AppColors.muted,
    };

    return Card(
      key: Key('printer-card-${profile.id}'),
      margin: const EdgeInsets.only(bottom: 10),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(
          color: profile.isActive ? AppColors.brand : AppColors.line,
          width: profile.isActive ? 1.8 : 1,
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(isBt ? Icons.bluetooth : Icons.usb, color: AppColors.forest),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        profile.name,
                        style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                      ),
                      Text(
                        '${profile.connectionType.label} · ${profile.paperWidth.millimeters} mm (${profile.charsPerLine} kol)',
                        style: const TextStyle(fontSize: 12, color: AppColors.muted),
                      ),
                    ],
                  ),
                ),
                if (profile.isActive)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    decoration: BoxDecoration(
                      color: AppColors.mintSoft,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: const Text(
                      'AKTIF',
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w800,
                        color: AppColors.forest,
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              'Alamat: ${profile.deviceAddress}',
              style: const TextStyle(fontSize: 11, fontFamily: 'monospace', color: AppColors.inkSoft),
            ),
            const SizedBox(height: 4),
            Text(
              'Status terakhir: ${profile.lastConnectionStatus.label}',
              style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: statusColor),
            ),
            if (profile.lastError != null && profile.lastError!.isNotEmpty) ...[
              const SizedBox(height: 4),
              Text(
                profile.lastError!,
                style: const TextStyle(fontSize: 11, color: AppColors.danger),
              ),
            ],
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                if (!profile.isActive)
                  FilledButton.tonal(
                    key: Key('activate-printer-${profile.id}'),
                    onPressed: busy ? null : onSelectActive,
                    child: const Text('Pilih Aktif'),
                  ),
                OutlinedButton(
                  key: Key('test-conn-printer-${profile.id}'),
                  onPressed: busy ? null : onTestConnection,
                  child: const Text('Tes Koneksi'),
                ),
                FilledButton(
                  key: Key('test-print-printer-${profile.id}'),
                  onPressed: busy ? null : onTestPrint,
                  child: const Text('Test Print'),
                ),
                TextButton(
                  key: Key('edit-printer-${profile.id}'),
                  onPressed: busy ? null : onEdit,
                  child: const Text('Ubah'),
                ),
                TextButton(
                  key: Key('delete-printer-${profile.id}'),
                  onPressed: busy ? null : onDelete,
                  style: TextButton.styleFrom(foregroundColor: AppColors.danger),
                  child: const Text('Hapus'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
