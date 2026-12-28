import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/network/connectivity_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/formatters.dart';
import '../../cart/presentation/cart_controller.dart';
import '../../receipt/presentation/receipt_screen.dart';
import '../domain/checkout_models.dart';
import 'checkout_controller.dart';

class _PaymentDraftRow {
  _PaymentDraftRow({required this.method, required int amount})
    : amountCtrl = TextEditingController(text: amount > 0 ? '$amount' : ''),
      tenderedCtrl = TextEditingController(text: amount > 0 ? '$amount' : ''),
      refCtrl = TextEditingController();

  String method;
  final TextEditingController amountCtrl;
  final TextEditingController tenderedCtrl;
  final TextEditingController refCtrl;

  void dispose() {
    amountCtrl.dispose();
    tenderedCtrl.dispose();
    refCtrl.dispose();
  }
}

class CheckoutScreen extends StatefulWidget {
  const CheckoutScreen({super.key});

  @override
  State<CheckoutScreen> createState() => _CheckoutScreenState();
}

class _CheckoutScreenState extends State<CheckoutScreen> {
  final List<_PaymentDraftRow> _paymentRows = [];
  final TextEditingController _noteCtrl = TextEditingController();

  int get _totalDue {
    final cart = context.read<CartController>();
    return cart.lastValidation?.totalAmount ?? cart.estimatedTotalAmount;
  }

  @override
  void initState() {
    super.initState();
    final cart = context.read<CartController>();
    final initialTotal = cart.lastValidation?.totalAmount ?? cart.estimatedTotalAmount;
    _paymentRows.add(_PaymentDraftRow(method: 'CASH', amount: initialTotal));
  }

  @override
  void dispose() {
    for (final r in _paymentRows) {
      r.dispose();
    }
    _noteCtrl.dispose();
    super.dispose();
  }

  int _sumEnteredAmounts() {
    var sum = 0;
    for (final r in _paymentRows) {
      sum += int.tryParse(r.amountCtrl.text.trim()) ?? 0;
    }
    return sum;
  }

  void _addSplitPaymentRow() {
    final remaining = _totalDue - _sumEnteredAmounts();
    setState(() {
      _paymentRows.add(
        _PaymentDraftRow(
          method: 'QRIS_MANUAL',
          amount: remaining > 0 ? remaining : 0,
        ),
      );
    });
  }

  void _removeSplitPaymentRow(int index) {
    if (_paymentRows.length <= 1) return;
    setState(() {
      final removed = _paymentRows.removeAt(index);
      removed.dispose();
    });
  }

  Future<void> _submit() async {
    final payments = <CheckoutPaymentInput>[];
    for (final row in _paymentRows) {
      final amount = int.tryParse(row.amountCtrl.text.trim()) ?? 0;
      if (amount <= 0) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Setiap baris pembayaran harus memiliki nominal > Rp0.')),
        );
        return;
      }
      int? tendered;
      if (row.method == 'CASH') {
        tendered = int.tryParse(row.tenderedCtrl.text.trim()) ?? amount;
      }
      payments.add(
        CheckoutPaymentInput(
          method: row.method,
          amount: amount,
          tenderedAmount: tendered,
          externalReference: row.refCtrl.text.trim().isEmpty ? null : row.refCtrl.text.trim(),
        ),
      );
    }

    final checkout = context.read<CheckoutController>();
    final result = await checkout.submitCheckout(
      payments: payments,
      note: _noteCtrl.text.trim().isEmpty ? null : _noteCtrl.text.trim(),
    );

    if (!mounted || result == null) return;

    Navigator.of(context).pushReplacement(
      MaterialPageRoute<void>(
        builder: (_) => ReceiptScreen(
          saleId: result.saleId,
          idempotentReplayed: result.idempotentReplayed,
        ),
      ),
    );
  }

  Future<void> _retryPending() async {
    final checkout = context.read<CheckoutController>();
    final result = await checkout.retryPendingCheckout();
    if (!mounted || result == null) return;

    Navigator.of(context).pushReplacement(
      MaterialPageRoute<void>(
        builder: (_) => ReceiptScreen(
          saleId: result.saleId,
          idempotentReplayed: result.idempotentReplayed,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final cart = context.watch<CartController>();
    final checkout = context.watch<CheckoutController>();
    final conn = context.watch<ConnectivityService>();
    final totalDue = cart.lastValidation?.totalAmount ?? cart.estimatedTotalAmount;
    final enteredSum = _sumEnteredAmounts();
    final diff = totalDue - enteredSum;

    return Scaffold(
      appBar: AppBar(title: const Text('Pembayaran & Checkout')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (checkout.hasPendingCheckout) ...[
            Card(
              color: AppColors.creamBg,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text(
                      'Transaksi Pending Terdeteksi (Pemulihan Idempotency)',
                      style: TextStyle(fontWeight: FontWeight.w800, color: AppColors.warning),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Key: ${checkout.pendingCheckout!.idempotencyKey}\n'
                      'Total: ${PosFormatters.rupiah(checkout.pendingCheckout!.totalAmount)}\n'
                      'Kirim ulang dengan kunci yang sama agar tidak terjadi transaksi ganda.',
                      style: const TextStyle(fontSize: 12),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: FilledButton(
                            key: const Key('retry-pending-checkout-btn'),
                            onPressed: conn.isOffline || checkout.isSubmitting ? null : _retryPending,
                            child: const Text('Kirim Ulang Transaksi Pending'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),
          ],
          if (conn.isOffline) ...[
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.dangerBg,
                borderRadius: BorderRadius.circular(12),
              ),
              child: const Text(
                'Anda sedang offline. Keranjang dapat disimpan sebagai draft lokal, tetapi transaksi tidak dapat diselesaikan sampai koneksi kembali.',
                style: TextStyle(fontSize: 12, color: AppColors.danger, fontWeight: FontWeight.w600),
              ),
            ),
            const SizedBox(height: 12),
          ],
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Ringkasan Tagihan Final', style: TextStyle(fontWeight: FontWeight.w800)),
                  const SizedBox(height: 8),
                  ...cart.items.map(
                    (it) => Padding(
                      padding: const EdgeInsets.symmetric(vertical: 3),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              '${it.productName} (${it.qty.toDisplayString()} ${it.unitSymbol})',
                              style: const TextStyle(fontSize: 13),
                            ),
                          ),
                          Text(
                            PosFormatters.rupiah(it.lineSubtotal),
                            style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const Divider(height: 18),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('Total Tagihan', style: TextStyle(fontWeight: FontWeight.w800)),
                      Text(
                        PosFormatters.rupiah(totalDue),
                        key: const Key('checkout-total-due'),
                        style: const TextStyle(
                          fontSize: 20,
                          fontWeight: FontWeight.w800,
                          color: AppColors.forest,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                'Metode Pembayaran (Single / Split)',
                style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
              ),
              TextButton.icon(
                key: const Key('add-split-payment-btn'),
                onPressed: _paymentRows.length >= 4 ? null : _addSplitPaymentRow,
                icon: const Icon(Icons.add, size: 18),
                label: const Text('Split Payment'),
              ),
            ],
          ),
          ...List.generate(_paymentRows.length, (idx) {
            final row = _paymentRows[idx];
            final amt = int.tryParse(row.amountCtrl.text.trim()) ?? 0;
            final tendered = int.tryParse(row.tenderedCtrl.text.trim()) ?? amt;
            final change = row.method == 'CASH' && tendered > amt ? tendered - amt : 0;

            return Card(
              margin: const EdgeInsets.only(bottom: 10),
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            initialValue: row.method,
                            decoration: const InputDecoration(labelText: 'Metode'),
                            items: const [
                              DropdownMenuItem(value: 'CASH', child: Text('Tunai (CASH)')),
                              DropdownMenuItem(
                                value: 'BANK_TRANSFER',
                                child: Text('Transfer Bank'),
                              ),
                              DropdownMenuItem(
                                value: 'QRIS_MANUAL',
                                child: Text('QRIS Manual'),
                              ),
                            ],
                            onChanged: (v) {
                              if (v == null) return;
                              setState(() => row.method = v);
                            },
                          ),
                        ),
                        if (_paymentRows.length > 1)
                          IconButton(
                            onPressed: () => _removeSplitPaymentRow(idx),
                            icon: const Icon(Icons.close, color: AppColors.danger),
                          ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      key: Key('payment-amount-$idx'),
                      controller: row.amountCtrl,
                      keyboardType: TextInputType.number,
                      onChanged: (_) => setState(() {}),
                      decoration: const InputDecoration(labelText: 'Nominal Pembayaran (Rp)'),
                    ),
                    if (row.method == 'CASH') ...[
                      const SizedBox(height: 10),
                      TextField(
                        key: Key('payment-tendered-$idx'),
                        controller: row.tenderedCtrl,
                        keyboardType: TextInputType.number,
                        onChanged: (_) => setState(() {}),
                        decoration: const InputDecoration(labelText: 'Uang Tunai Diterima (Rp)'),
                      ),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: [
                          ActionChip(
                            key: Key('cash-quick-exact-$idx'),
                            label: const Text('Uang Pas', style: TextStyle(fontSize: 12)),
                            onPressed: () {
                              setState(() {
                                row.tenderedCtrl.text = '$amt';
                              });
                            },
                          ),
                          for (final denom in const [5000, 10000, 20000, 50000, 100000])
                            ActionChip(
                              label: Text(
                                PosFormatters.rupiah(denom),
                                style: const TextStyle(fontSize: 12),
                              ),
                              onPressed: () {
                                setState(() {
                                  row.tenderedCtrl.text = '$denom';
                                });
                              },
                            ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Kembalian: ${PosFormatters.rupiah(change)}',
                        key: Key('payment-change-$idx'),
                        style: const TextStyle(
                          fontWeight: FontWeight.w800,
                          color: AppColors.brandDark,
                        ),
                      ),
                    ] else ...[
                      const SizedBox(height: 10),
                      TextField(
                        controller: row.refCtrl,
                        decoration: const InputDecoration(
                          labelText: 'No. Referensi Transfer / QRIS (opsional)',
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            );
          }),
          TextField(
            controller: _noteCtrl,
            decoration: const InputDecoration(labelText: 'Catatan Transaksi (opsional)'),
          ),
          const SizedBox(height: 12),
          if (diff != 0)
            Text(
              diff > 0
                  ? 'Kurang bayar: ${PosFormatters.rupiah(diff)}'
                  : 'Kelebihan alokasi pembayaran: ${PosFormatters.rupiah(-diff)} (sesuaikan nominal)',
              style: const TextStyle(
                fontSize: 13,
                color: AppColors.danger,
                fontWeight: FontWeight.w700,
              ),
            ),
          if (checkout.errorMessage != null) ...[
            const SizedBox(height: 8),
            Container(
              key: const Key('checkout-error'),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.dangerBg,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Text(
                checkout.errorMessage!,
                style: const TextStyle(fontSize: 12, color: AppColors.danger),
              ),
            ),
          ],
          const SizedBox(height: 16),
          ElevatedButton(
            key: const Key('confirm-checkout-btn'),
            onPressed: conn.isOffline || checkout.isSubmitting || diff != 0 ? null : _submit,
            child: checkout.isSubmitting
                ? const SizedBox(
                    width: 20,
                    height: 20,
                    child: CircularProgressIndicator(strokeWidth: 2.2),
                  )
                : Text('Selesaikan Transaksi · ${PosFormatters.rupiah(totalDue)}'),
          ),
        ],
      ),
    );
  }
}
