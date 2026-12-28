import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../../core/errors/api_exception.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/formatters.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../printer/domain/printer_models.dart';
import '../../printer/presentation/printer_controller.dart';
import '../../printer/presentation/printer_management_screen.dart';
import '../data/receipt_repository.dart';
import '../domain/receipt_models.dart';

/// Struk Digital & Cetak Thermal POS (Fase 5 — print job terpisah penuh dari transaksi).
class ReceiptScreen extends StatefulWidget {
  const ReceiptScreen({
    super.key,
    required this.saleId,
    this.initialReceipt,
    this.idempotentReplayed = false,
  });

  final String saleId;
  final DigitalReceipt? initialReceipt;
  final bool idempotentReplayed;

  @override
  State<ReceiptScreen> createState() => _ReceiptScreenState();
}

class _ReceiptScreenState extends State<ReceiptScreen> {
  DigitalReceipt? _receipt;
  bool _loading = true;
  String? _error;
  List<PrintJob> _salePrintJobs = const [];
  PrintJobResult? _lastPrintResult;

  @override
  void initState() {
    super.initState();
    if (widget.initialReceipt != null) {
      _receipt = widget.initialReceipt;
      _loading = false;
      _loadSalePrintJobs();
    } else {
      _load();
    }
  }

  Future<void> _loadSalePrintJobs() async {
    final printerCtrl = context.read<PrinterController?>();
    if (printerCtrl == null) return;
    final jobs = await printerCtrl.jobsForSale(widget.saleId);
    if (!mounted) return;
    setState(() => _salePrintJobs = jobs);
  }

  Future<void> _printThermal({
    PrinterProfile? targetProfile,
    bool isReprint = false,
  }) async {
    final receipt = _receipt;
    final printerCtrl = context.read<PrinterController?>();
    if (receipt == null || printerCtrl == null) return;

    final cashierName = context.read<AuthController>().session?.user.fullName;
    final result = await printerCtrl.printReceipt(
      receipt: receipt,
      targetProfile: targetProfile,
      cashierName: cashierName,
      isReprint: isReprint,
    );
    if (!mounted) return;
    setState(() => _lastPrintResult = result);
    await _loadSalePrintJobs();
  }

  Future<void> _showPrintPreviewDialog() async {
    final receipt = _receipt;
    final printerCtrl = context.read<PrinterController?>();
    if (receipt == null || printerCtrl == null) return;

    final active = printerCtrl.activeProfile;
    final cashierName = context.read<AuthController>().session?.user.fullName;
    final previewLines = printerCtrl.buildReceiptPreview(
      receipt: receipt,
      profile: active,
      cashierName: cashierName,
      isReprint: _salePrintJobs.any((j) => j.status == PrintJobStatus.success),
    );

    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          'Preview Struk (${active?.paperWidth.millimeters ?? 58} mm · ${active?.charsPerLine ?? 32} kol)',
        ),
        content: SingleChildScrollView(
          child: Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: AppColors.line),
            ),
            child: SelectableText(
              previewLines.join('\n'),
              key: const Key('receipt-preview-text'),
              style: const TextStyle(fontFamily: 'monospace', fontSize: 11, height: 1.3),
            ),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Tutup')),
          if (active != null)
            FilledButton.icon(
              onPressed: () {
                Navigator.of(ctx).pop();
                _printThermal(
                  isReprint: _salePrintJobs.any((j) => j.status == PrintJobStatus.success),
                );
              },
              icon: const Icon(Icons.print),
              label: const Text('Cetak Sekarang'),
            ),
        ],
      ),
    );
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final repo = context.read<ReceiptRepository>();
      final data = await repo.fetchReceipt(widget.saleId);
      if (!mounted) return;
      setState(() => _receipt = data);
      await _loadSalePrintJobs();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.userMessage);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = 'Gagal memuat struk: $e');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _copyReceiptText() async {
    final receipt = _receipt;
    if (receipt == null) return;
    final cashierName = context.read<AuthController>().session?.user.fullName;
    final text = receipt.toShareableText(cashierName: cashierName);
    await Clipboard.setData(ClipboardData(text: text));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Teks struk digital disalin ke clipboard.')),
    );
  }

  @override
  Widget build(BuildContext context) {
    final cashierName = context.watch<AuthController>().session?.user.fullName ?? 'Kasir';
    final printerCtrl = context.watch<PrinterController?>();
    final activePrinter = printerCtrl?.activeProfile;
    final hasPrintedBefore = _salePrintJobs.any((j) => j.status == PrintJobStatus.success);
    final latestJob = _lastPrintResult?.job ?? (_salePrintJobs.isNotEmpty ? _salePrintJobs.first : null);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Struk Digital'),
        actions: [
          if (_receipt != null)
            IconButton(
              key: const Key('copy-receipt-btn'),
              onPressed: _copyReceiptText,
              icon: const Icon(Icons.copy_all),
              tooltip: 'Salin Struk Digital',
            ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(_error!, textAlign: TextAlign.center),
                        const SizedBox(height: 12),
                        OutlinedButton(onPressed: _load, child: const Text('Coba Lagi')),
                      ],
                    ),
                  ),
                )
              : _receipt == null
                  ? const Center(child: Text('Struk tidak ditemukan.'))
                  : ListView(
                      padding: const EdgeInsets.all(16),
                      children: [
                        if (widget.idempotentReplayed)
                          Container(
                            margin: const EdgeInsets.only(bottom: 12),
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                              color: AppColors.mintSoft,
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: const Text(
                              'Dipulihkan secara aman dari hasil transaksi server sebelumnya (Idempotent Replay).',
                              style: TextStyle(fontSize: 12, color: AppColors.forest),
                            ),
                          ),
                        Card(
                          child: Padding(
                            padding: const EdgeInsets.all(18),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                const Icon(Icons.check_circle, color: AppColors.brand, size: 42),
                                const SizedBox(height: 8),
                                Text(
                                  _receipt!.store.storeName,
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                                ),
                                if (_receipt!.store.address != null)
                                  Text(
                                    _receipt!.store.address!,
                                    textAlign: TextAlign.center,
                                    style: const TextStyle(fontSize: 12, color: AppColors.muted),
                                  ),
                                const SizedBox(height: 8),
                                Text(
                                  _receipt!.sale.receiptNumber,
                                  key: const Key('receipt-number'),
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(
                                    fontFamily: 'monospace',
                                    fontWeight: FontWeight.w800,
                                    fontSize: 15,
                                  ),
                                ),
                                Text(
                                  PosFormatters.witaDateTime(_receipt!.sale.completedAt),
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(fontSize: 12, color: AppColors.muted),
                                ),
                                Text(
                                  'Kasir: $cashierName · Status: ${PosFormatters.saleStatusLabel(_receipt!.sale.status)}',
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(fontSize: 12, color: AppColors.inkSoft),
                                ),
                                const Divider(height: 24),
                                ..._receipt!.items.map(
                                  (item) => Padding(
                                    padding: const EdgeInsets.symmetric(vertical: 5),
                                    child: Row(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                item.productNameSnapshot,
                                                style: const TextStyle(fontWeight: FontWeight.w700),
                                              ),
                                              Text(
                                                '${item.qty.toDisplayString()} ${item.unitNameSnapshot} × '
                                                '${PosFormatters.rupiah(item.finalUnitPrice)}'
                                                '${item.isPriceOverridden ? ' (Override)' : ''}',
                                                style: const TextStyle(
                                                  fontSize: 12,
                                                  color: AppColors.muted,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                        Text(
                                          PosFormatters.rupiah(item.lineSubtotal),
                                          style: const TextStyle(fontWeight: FontWeight.w700),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                                const Divider(height: 24),
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    const Text('Total', style: TextStyle(fontWeight: FontWeight.w800)),
                                    Text(
                                      PosFormatters.rupiah(_receipt!.sale.totalAmount),
                                      key: const Key('receipt-total'),
                                      style: const TextStyle(
                                        fontSize: 18,
                                        fontWeight: FontWeight.w800,
                                        color: AppColors.forest,
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 10),
                                ..._receipt!.payments.map(
                                  (p) => Padding(
                                    padding: const EdgeInsets.symmetric(vertical: 2),
                                    child: Column(
                                      children: [
                                        Row(
                                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                          children: [
                                            Text(
                                              '${p.direction == 'OUT' ? 'Refund ' : ''}'
                                              '${PosFormatters.paymentMethodLabel(p.method)}',
                                              style: const TextStyle(fontSize: 12),
                                            ),
                                            Text(
                                              PosFormatters.rupiah(p.amount),
                                              style: const TextStyle(
                                                fontSize: 12,
                                                fontWeight: FontWeight.w700,
                                              ),
                                            ),
                                          ],
                                        ),
                                        if (p.tenderedAmount != null)
                                          Row(
                                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                            children: [
                                              const Text(
                                                '  Uang diterima',
                                                style: TextStyle(fontSize: 11, color: AppColors.muted),
                                              ),
                                              Text(
                                                PosFormatters.rupiah(p.tenderedAmount!),
                                                style: const TextStyle(fontSize: 11),
                                              ),
                                            ],
                                          ),
                                        if (p.changeAmount != null && p.changeAmount! > 0)
                                          Row(
                                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                            children: [
                                              const Text(
                                                '  Kembalian',
                                                style: TextStyle(fontSize: 11, color: AppColors.muted),
                                              ),
                                              Text(
                                                PosFormatters.rupiah(p.changeAmount!),
                                                style: const TextStyle(
                                                  fontSize: 11,
                                                  fontWeight: FontWeight.w700,
                                                  color: AppColors.brandDark,
                                                ),
                                              ),
                                            ],
                                          ),
                                      ],
                                    ),
                                  ),
                                ),
                                if (_receipt!.store.receiptFooter != null) ...[
                                  const Divider(height: 24),
                                  Text(
                                    _receipt!.store.receiptFooter!,
                                    textAlign: TextAlign.center,
                                    style: const TextStyle(fontSize: 12, color: AppColors.muted),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(height: 12),
                        if (printerCtrl != null) ...[
                          Card(
                            key: const Key('receipt-printer-card'),
                            child: Padding(
                              padding: const EdgeInsets.all(14),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  Row(
                                    children: [
                                      const Icon(Icons.print_outlined, color: AppColors.forest, size: 20),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: Text(
                                          activePrinter != null
                                              ? 'Printer Aktif: ${activePrinter.name} (${activePrinter.paperWidth.millimeters} mm)'
                                              : 'Belum ada printer aktif',
                                          style: const TextStyle(
                                            fontSize: 13,
                                            fontWeight: FontWeight.w700,
                                          ),
                                        ),
                                      ),
                                      TextButton(
                                        key: const Key('open-printer-settings-btn'),
                                        onPressed: () {
                                          Navigator.of(context).push(
                                            MaterialPageRoute<void>(
                                              builder: (_) => const PrinterManagementScreen(),
                                            ),
                                          );
                                        },
                                        child: const Text('Atur'),
                                      ),
                                    ],
                                  ),
                                  if (printerCtrl.profiles.length > 1) ...[
                                    const SizedBox(height: 6),
                                    Wrap(
                                      spacing: 6,
                                      runSpacing: 4,
                                      children: printerCtrl.profiles.map((p) {
                                        return ChoiceChip(
                                          key: Key('quick-switch-printer-${p.id}'),
                                          label: Text('${p.name} (${p.paperWidth.millimeters}mm)'),
                                          selected: p.isActive,
                                          onSelected: (_) => printerCtrl.selectActivePrinter(p.id),
                                        );
                                      }).toList(),
                                    ),
                                  ],
                                  if (latestJob != null) ...[
                                    const SizedBox(height: 8),
                                    Container(
                                      key: const Key('receipt-print-status-box'),
                                      padding: const EdgeInsets.all(10),
                                      decoration: BoxDecoration(
                                        color: latestJob.status == PrintJobStatus.success
                                            ? AppColors.mintSoft
                                            : latestJob.status == PrintJobStatus.unknown
                                                ? AppColors.creamBg
                                                : AppColors.dangerBg,
                                        borderRadius: BorderRadius.circular(10),
                                      ),
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            'Status Cetak: ${latestJob.status.label} (${latestJob.status.code})',
                                            style: TextStyle(
                                              fontSize: 12,
                                              fontWeight: FontWeight.w800,
                                              color: latestJob.status == PrintJobStatus.success
                                                  ? AppColors.forest
                                                  : latestJob.status == PrintJobStatus.unknown
                                                      ? AppColors.warning
                                                      : AppColors.danger,
                                            ),
                                          ),
                                          if (latestJob.errorMessage != null) ...[
                                            const SizedBox(height: 4),
                                            Text(
                                              latestJob.errorMessage!,
                                              style: const TextStyle(fontSize: 11),
                                            ),
                                          ],
                                          if (latestJob.status == PrintJobStatus.failed ||
                                              latestJob.status == PrintJobStatus.unknown)
                                            const Padding(
                                              padding: EdgeInsets.only(top: 4),
                                              child: Text(
                                                'Transaksi tetap tersimpan aman di server. Cetak ulang manual tidak membuat transaksi ganda.',
                                                style: TextStyle(
                                                  fontSize: 11,
                                                  fontWeight: FontWeight.w600,
                                                  color: AppColors.inkSoft,
                                                ),
                                              ),
                                            ),
                                        ],
                                      ),
                                    ),
                                  ],
                                  const SizedBox(height: 10),
                                  Row(
                                    children: [
                                      Expanded(
                                        child: OutlinedButton.icon(
                                          key: const Key('preview-receipt-btn'),
                                          onPressed: _showPrintPreviewDialog,
                                          icon: const Icon(Icons.visibility_outlined, size: 18),
                                          label: const Text('Preview'),
                                        ),
                                      ),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: FilledButton.icon(
                                          key: Key(
                                            hasPrintedBefore
                                                ? 'reprint-receipt-btn'
                                                : 'print-receipt-btn',
                                          ),
                                          onPressed: printerCtrl.isBusy
                                              ? null
                                              : () => _printThermal(isReprint: hasPrintedBefore),
                                          icon: const Icon(Icons.print, size: 18),
                                          label: Text(
                                            hasPrintedBefore ? 'Cetak Ulang' : 'Cetak Struk',
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                          ),
                          const SizedBox(height: 10),
                        ],
                        OutlinedButton.icon(
                          onPressed: _copyReceiptText,
                          icon: const Icon(Icons.share_outlined),
                          label: const Text('Salin Teks Struk Digital'),
                        ),
                        const SizedBox(height: 8),
                        ElevatedButton(
                          onPressed: () => Navigator.of(context).pop(),
                          child: const Text('Selesai'),
                        ),
                      ],
                    ),
    );
  }
}
