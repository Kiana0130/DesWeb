import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/network/connectivity_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/theme/ui_feedback.dart';
import '../../../core/utils/decimal_qty.dart';
import '../../../core/utils/formatters.dart';
import '../../approval/data/owner_approval_repository.dart';
import '../../approval/presentation/owner_approval_dialog.dart';
import '../../checkout/presentation/checkout_screen.dart';
import '../domain/cart_models.dart';
import 'cart_controller.dart';

class CartScreen extends StatelessWidget {
  const CartScreen({super.key});

  Future<void> _openOverrideDialog(BuildContext context, DraftCartItem item) async {
    final priceCtrl = TextEditingController(
      text: (item.overridePrice ?? item.defaultUnitPrice).toString(),
    );
    final reasonCtrl = TextEditingController(text: item.overrideReason ?? '');
    String? errorText;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setStateDialog) => AlertDialog(
          title: const Text('Atur Harga Khusus (Override)'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                '${item.productName} (${item.unitName})\nHarga baku: ${PosFormatters.rupiah(item.defaultUnitPrice)}',
                style: const TextStyle(fontSize: 12, color: AppColors.inkSoft),
              ),
              const SizedBox(height: 12),
              TextField(
                key: const Key('override-price-input'),
                controller: priceCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: 'Harga akhir per satuan (Rp)',
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                key: const Key('override-reason-input'),
                controller: reasonCtrl,
                decoration: const InputDecoration(
                  labelText: 'Alasan perubahan harga',
                  hintText: 'Contoh: Pelanggan tetap / beli banyak',
                ),
              ),
              if (errorText != null) ...[
                const SizedBox(height: 8),
                Text(errorText!, style: const TextStyle(color: AppColors.danger, fontSize: 12)),
              ],
            ],
          ),
          actions: [
            if (item.isPriceOverridden)
              TextButton(
                onPressed: () async {
                  await context.read<CartController>().setPriceOverride(
                        productUnitId: item.productUnitId,
                        overridePrice: null,
                        reason: null,
                      );
                  if (ctx.mounted) Navigator.of(ctx).pop();
                },
                child: const Text('Reset Harga Baku'),
              ),
            TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Batal')),
            FilledButton(
              key: const Key('override-save-btn'),
              onPressed: () async {
                final parsedPrice = int.tryParse(priceCtrl.text.trim());
                if (parsedPrice == null || parsedPrice <= 0) {
                  setStateDialog(() => errorText = 'Masukkan angka harga bulat > 0.');
                  return;
                }
                final err = await context.read<CartController>().setPriceOverride(
                      productUnitId: item.productUnitId,
                      overridePrice: parsedPrice,
                      reason: reasonCtrl.text,
                    );
                if (err != null) {
                  setStateDialog(() => errorText = err);
                  return;
                }
                if (ctx.mounted) Navigator.of(ctx).pop();
              },
              child: const Text('Terapkan'),
            ),
          ],
        ),
      ),
    );
    priceCtrl.dispose();
    reasonCtrl.dispose();
  }

  Future<void> _requestOwnerPin(BuildContext context, DraftCartItem item) async {
    final result = await showDialog<OwnerApprovalTokenResult?>(
      context: context,
      barrierDismissible: false,
      builder: (_) => OwnerApprovalDialog(
        productUnitId: item.productUnitId,
        productName: item.productName,
        unitName: item.unitName,
        defaultUnitPrice: item.defaultUnitPrice,
        proposedFinalPrice: item.effectiveUnitPrice,
        overrideReason: item.overrideReason ?? 'Override harga kasir',
      ),
    );

    if (result != null && context.mounted) {
      final cart = context.read<CartController>();
      cart.attachApprovalToken(
        productUnitId: item.productUnitId,
        expectedFinalUnitPrice: result.finalUnitPrice,
        approvalToken: result.approvalToken,
        approverFullName: result.approverFullName,
      );
      await cart.validateWithServer();
    }
  }

  Future<void> _openQtyEditDialog(BuildContext context, DraftCartItem item) async {
    final ctrl = TextEditingController(text: item.qty.toApiString());
    String? errText;
    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: Text('Ubah Jumlah (${item.unitSymbol})'),
          content: TextField(
            controller: ctrl,
            keyboardType: TextInputType.numberWithOptions(decimal: item.allowFractionalQty),
            decoration: InputDecoration(
              labelText: item.allowFractionalQty
                  ? 'Kuantitas (boleh desimal, maks 3 digit)'
                  : 'Kuantitas (bilangan bulat)',
              errorText: errText,
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Batal')),
            FilledButton(
              onPressed: () async {
                final parsed = DecimalQty.tryParse(ctrl.text);
                if (parsed == null) {
                  setDialog(() => errText = 'Format angka tidak valid.');
                  return;
                }
                final err = await context
                    .read<CartController>()
                    .updateQuantity(item.productUnitId, parsed);
                if (err != null) {
                  setDialog(() => errText = err);
                  return;
                }
                if (ctx.mounted) Navigator.of(ctx).pop();
              },
              child: const Text('Simpan'),
            ),
          ],
        ),
      ),
    );
    ctrl.dispose();
  }

  Future<void> _proceedToCheckout(BuildContext context) async {
    final connectivity = context.read<ConnectivityService>();
    if (connectivity.isOffline) return;

    final cart = context.read<CartController>();
    final validated = await cart.validateWithServer();
    if (!context.mounted) return;
    if (validated == null) return;

    if (!validated.valid) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Keranjang belum valid di server. Periksa peringatan stok, harga, atau persetujuan Owner.',
          ),
        ),
      );
      return;
    }

    Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => const CheckoutScreen()),
    );
  }

  @override
  Widget build(BuildContext context) {
    final cart = context.watch<CartController>();
    final connectivity = context.watch<ConnectivityService>();
    final validation = cart.lastValidation;

    if (cart.isEmpty) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.shopping_cart_outlined, size: 52, color: AppColors.muted),
              SizedBox(height: 10),
              Text(
                'Keranjang POS masih kosong',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
              ),
              SizedBox(height: 4),
              Text(
                'Scan barcode/QR atau pilih produk di tab Katalog untuk mulai transaksi.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 13, color: AppColors.muted),
              ),
            ],
          ),
        ),
      );
    }

    return Column(
      children: [
        // Badge Draft Lokal & Peringatan Offline
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (cart.isDraftUnvalidated || connectivity.isOffline)
                Container(
                  key: const Key('draft-local-badge'),
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(
                    color: AppColors.creamBg,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: AppColors.creamBorder),
                  ),
                  child: const Row(
                    children: [
                      Icon(Icons.edit_note, size: 18, color: AppColors.warning),
                      SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'Draft Lokal — Belum Tersinkronisasi',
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
              if (connectivity.isOffline) ...[
                const SizedBox(height: 8),
                Container(
                  key: const Key('offline-checkout-lock-banner'),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: AppColors.dangerBg,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: AppColors.danger.withValues(alpha: 0.4)),
                  ),
                  child: const Text(
                    'Anda sedang offline. Keranjang dapat disimpan sebagai draft lokal, tetapi transaksi tidak dapat diselesaikan sampai koneksi kembali.',
                    style: TextStyle(
                      fontSize: 12,
                      color: AppColors.danger,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
              if (cart.validationError != null) ...[
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: AppColors.dangerBg,
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Text(
                    cart.validationError!,
                    style: const TextStyle(fontSize: 12, color: AppColors.danger),
                  ),
                ),
              ],
            ],
          ),
        ),
        Expanded(
          child: ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: cart.items.length,
            separatorBuilder: (_, _) => const SizedBox(height: 10),
            itemBuilder: (ctx, index) {
              final item = cart.items[index];
              final serverItem = validation?.findItem(item.productUnitId);

              return Card(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  item.productName,
                                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                                ),
                                Text(
                                  '${item.unitName} (${item.unitSymbol}) · '
                                  '${PosFormatters.rupiah(item.effectiveUnitPrice)}',
                                  style: const TextStyle(fontSize: 12, color: AppColors.inkSoft),
                                ),
                                if (item.isPriceOverridden)
                                  Text(
                                    'Override dari ${PosFormatters.rupiah(item.defaultUnitPrice)} '
                                    '(-${item.discountPercent.toStringAsFixed(1)}%) · ${item.overrideReason}',
                                    style: const TextStyle(
                                      fontSize: 11,
                                      color: AppColors.warning,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                if (item.approvalToken != null)
                                  Text(
                                    'Disetujui Owner: ${item.approvedByName ?? 'PIN Owner'}',
                                    style: const TextStyle(
                                      fontSize: 11,
                                      color: AppColors.brandDark,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                          IconButton(
                            onPressed: () => cart.removeItem(item.productUnitId),
                            icon: const Icon(Icons.delete_outline, color: AppColors.danger),
                            tooltip: 'Hapus item',
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          if (!item.allowFractionalQty) ...[
                            IconButton.outlined(
                              visualDensity: VisualDensity.compact,
                              onPressed: () {
                                PosHaptics.tap();
                                cart.updateQuantity(
                                  item.productUnitId,
                                  DecimalQty.fromMilli(item.qty.milliUnits - 1000),
                                );
                              },
                              icon: const Icon(Icons.remove, size: 16),
                            ),
                            InkWell(
                              onTap: () => _openQtyEditDialog(ctx, item),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                                child: Text(
                                  '${item.qty.toDisplayString()} ${item.unitSymbol}',
                                  style: AppText.priceInline,
                                ),
                              ),
                            ),
                            IconButton.outlined(
                              visualDensity: VisualDensity.compact,
                              onPressed: () {
                                PosHaptics.tap();
                                cart.updateQuantity(
                                  item.productUnitId,
                                  DecimalQty.fromMilli(item.qty.milliUnits + 1000),
                                );
                              },
                              icon: const Icon(Icons.add, size: 16),
                            ),
                          ] else
                            OutlinedButton(
                              onPressed: () => _openQtyEditDialog(ctx, item),
                              child: Text('${item.qty.toDisplayString()} ${item.unitSymbol}'),
                            ),
                          const SizedBox(width: 8),
                          TextButton(
                            key: Key('override-btn-${item.productUnitId}'),
                            onPressed: () => _openOverrideDialog(ctx, item),
                            child: const Text('Harga Khusus'),
                          ),
                          const Spacer(),
                          Text(
                            PosFormatters.rupiah(item.lineSubtotal),
                            style: AppText.priceInline,
                          ),
                        ],
                      ),
                      if (serverItem != null && serverItem.issues.isNotEmpty) ...[
                        const SizedBox(height: 8),
                        ...serverItem.issues.map(
                          (issue) => Container(
                            width: double.infinity,
                            margin: const EdgeInsets.only(bottom: 6),
                            padding: const EdgeInsets.all(8),
                            decoration: BoxDecoration(
                              color: AppColors.dangerBg,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              issue.message,
                              style: const TextStyle(fontSize: 12, color: AppColors.danger),
                            ),
                          ),
                        ),
                        if (serverItem.hasPriceChanged)
                          OutlinedButton(
                            onPressed: () => cart.acceptServerDefaultPrice(
                              item.productUnitId,
                              serverItem.defaultUnitPrice,
                            ),
                            child: Text(
                              'Gunakan Harga Server (${PosFormatters.rupiah(serverItem.defaultUnitPrice)})',
                            ),
                          ),
                        if (serverItem.needsApproval && connectivity.isOnline)
                          FilledButton.icon(
                            key: Key('request-pin-btn-${item.productUnitId}'),
                            onPressed: () => _requestOwnerPin(ctx, item),
                            icon: const Icon(Icons.key, size: 18),
                            label: const Text('Minta Persetujuan PIN Owner'),
                          ),
                      ],
                    ],
                  ),
                ),
              );
            },
          ),
        ),
        // Bottom summary bar (Thumb Zone)
        ThumbZoneBar(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('Total Estimasi', style: AppText.bodyMuted),
                  AnimatedPriceText(
                    PosFormatters.rupiah(validation?.totalAmount ?? cart.estimatedTotalAmount),
                    textKey: const Key('cart-total-amount'),
                    style: AppText.priceTotal,
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.sm),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      key: const Key('validate-cart-btn'),
                      onPressed: connectivity.isOffline || cart.isValidating
                          ? null
                          : () {
                              PosHaptics.tap();
                              cart.validateWithServer();
                            },
                      child: Text(cart.isValidating ? 'Validasi...' : 'Validasi Server'),
                    ),
                  ),
                  const SizedBox(width: AppSpacing.xs),
                  Expanded(
                    flex: 2,
                    child: ElevatedButton(
                      key: const Key('proceed-checkout-btn'),
                      onPressed: connectivity.isOffline || cart.isValidating
                          ? null
                          : () {
                              PosHaptics.tap();
                              _proceedToCheckout(context);
                            },
                      child: Text(
                        connectivity.isOffline ? 'Checkout Terkunci (Offline)' : 'Lanjut Bayar',
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }
}
