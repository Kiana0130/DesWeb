import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../../core/errors/api_exception.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/decimal_qty.dart';
import '../../../core/utils/formatters.dart';
import '../data/owner_approval_repository.dart';

/// Dialog input PIN 6 digit Owner langsung di perangkat kasir (OPEN-02).
///
/// Keamanan:
/// - PIN diinput secara masked (`obscureText: true`), tepat 6 digit.
/// - PIN langsung dibersihkan dari controller setelah submit/tutup dan tidak pernah disimpan/dicatat.
/// - Hanya menerbitkan `approvalToken` sekali pakai di memori tanpa membuat sesi Owner.
class OwnerApprovalDialog extends StatefulWidget {
  const OwnerApprovalDialog({
    super.key,
    required this.productUnitId,
    required this.productName,
    required this.unitName,
    required this.defaultUnitPrice,
    required this.proposedFinalPrice,
    required this.overrideReason,
  });

  final String productUnitId;
  final String productName;
  final String unitName;
  final int defaultUnitPrice;
  final int proposedFinalPrice;
  final String overrideReason;

  @override
  State<OwnerApprovalDialog> createState() => _OwnerApprovalDialogState();
}

class _OwnerApprovalDialogState extends State<OwnerApprovalDialog> {
  final TextEditingController _pinCtrl = TextEditingController();
  bool _submitting = false;
  String? _error;

  @override
  void dispose() {
    _pinCtrl.clear();
    _pinCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final pin = _pinCtrl.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(pin)) {
      setState(() => _error = 'PIN Owner harus tepat 6 digit angka.');
      return;
    }

    setState(() {
      _submitting = true;
      _error = null;
    });

    try {
      final repo = context.read<OwnerApprovalRepository>();
      final tokenResult = await repo.requestOverrideApproval(
        ownerPin: pin,
        productUnitId: widget.productUnitId,
        finalUnitPrice: widget.proposedFinalPrice,
        reason: widget.overrideReason,
      );
      _pinCtrl.clear();
      if (mounted) {
        Navigator.of(context).pop(tokenResult);
      }
    } on ApiException catch (e) {
      _pinCtrl.clear();
      if (mounted) {
        setState(() => _error = e.userMessage);
      }
    } catch (_) {
      _pinCtrl.clear();
      if (mounted) {
        setState(() => _error = 'Gagal memverifikasi PIN Owner.');
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final discountPct = DecimalQty.computeDiscountPercent(
      widget.defaultUnitPrice,
      widget.proposedFinalPrice,
    );

    return AlertDialog(
      title: const Text('Persetujuan PIN Owner'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              '${widget.productName} (${widget.unitName})',
              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
            ),
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: AppColors.creamBg,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: AppColors.creamBorder),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Harga baku: ${PosFormatters.rupiah(widget.defaultUnitPrice)}',
                      style: const TextStyle(fontSize: 12)),
                  Text(
                    'Harga khusus: ${PosFormatters.rupiah(widget.proposedFinalPrice)} '
                    '(diskon ${discountPct.toStringAsFixed(2)}%)',
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                  ),
                  Text('Alasan: ${widget.overrideReason}', style: const TextStyle(fontSize: 12)),
                ],
              ),
            ),
            const SizedBox(height: 12),
            const Text(
              'Serahkan perangkat ke Owner untuk memasukkan PIN 6 digit. '
              'Persetujuan ini hanya berlaku satu kali untuk item dan harga di atas.',
              style: TextStyle(fontSize: 12, color: AppColors.muted),
            ),
            const SizedBox(height: 12),
            TextField(
              key: const Key('owner-pin-input'),
              controller: _pinCtrl,
              enabled: !_submitting,
              obscureText: true,
              keyboardType: TextInputType.number,
              maxLength: 6,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              decoration: const InputDecoration(
                labelText: 'PIN Owner (6 digit)',
                hintText: '••••••',
                counterText: '',
              ),
              onSubmitted: (_) => _submit(),
            ),
            if (_error != null) ...[
              const SizedBox(height: 8),
              Text(
                _error!,
                key: const Key('owner-pin-error'),
                style: const TextStyle(color: AppColors.danger, fontSize: 12),
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _submitting ? null : () => Navigator.of(context).pop(null),
          child: const Text('Batal'),
        ),
        FilledButton(
          key: const Key('owner-pin-submit'),
          onPressed: _submitting ? null : _submit,
          child: _submitting
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                )
              : const Text('Verifikasi PIN'),
        ),
      ],
    );
  }
}
