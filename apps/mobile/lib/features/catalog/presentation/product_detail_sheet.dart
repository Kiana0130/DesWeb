import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/theme/ui_feedback.dart';
import '../../../core/utils/decimal_qty.dart';
import '../../../core/utils/formatters.dart';
import '../../cart/presentation/cart_controller.dart';
import '../domain/catalog_models.dart';

/// Bottom sheet pemilihan multi-satuan dan kuantitas (bulat atau pecahan).
class ProductDetailSheet extends StatefulWidget {
  const ProductDetailSheet({super.key, required this.product});

  final ProductWithUnits product;

  @override
  State<ProductDetailSheet> createState() => _ProductDetailSheetState();
}

class _ProductDetailSheetState extends State<ProductDetailSheet> {
  late CachedProductUnit _selectedUnit;
  DecimalQty _qty = DecimalQty.one;
  final TextEditingController _fractionalCtrl = TextEditingController(text: '1');
  String? _error;

  @override
  void initState() {
    super.initState();
    _selectedUnit = widget.product.units.first;
  }

  @override
  void dispose() {
    _fractionalCtrl.dispose();
    super.dispose();
  }

  void _selectUnit(CachedProductUnit unit) {
    PosHaptics.tap();
    setState(() {
      _selectedUnit = unit;
      _qty = DecimalQty.one;
      _fractionalCtrl.text = '1';
      _error = null;
    });
  }

  Future<void> _addToCart() async {
    DecimalQty targetQty = _qty;
    if (_selectedUnit.allowFractionalQty) {
      final parsed = DecimalQty.tryParse(_fractionalCtrl.text);
      if (parsed == null || !parsed.isPositive) {
        setState(() => _error = 'Masukkan angka kuantitas positif (maks 3 angka desimal).');
        return;
      }
      targetQty = parsed;
    }

    final cart = context.read<CartController>();
    final err = await cart.addOrIncrementItem(
      productUnitId: _selectedUnit.id,
      productId: widget.product.id,
      productName: widget.product.name,
      unitName: _selectedUnit.name,
      unitSymbol: _selectedUnit.unitSymbol,
      qty: targetQty,
      defaultUnitPrice: _selectedUnit.sellPrice,
      allowFractionalQty: _selectedUnit.allowFractionalQty,
    );

    if (!mounted) return;
    if (err != null) {
      setState(() => _error = err);
      return;
    }
    PosHaptics.success();
    Navigator.of(context).pop(true);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          'Ditambahkan: ${widget.product.name} (${_selectedUnit.name}) × ${targetQty.toDisplayString()}',
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final effectiveQty = _selectedUnit.allowFractionalQty
        ? (DecimalQty.tryParse(_fractionalCtrl.text) ?? _qty)
        : _qty;

    return SafeArea(
      top: false,
      child: Padding(
        padding: EdgeInsets.only(
          left: 20,
          right: 20,
          top: 8,
          bottom: MediaQuery.of(context).viewInsets.bottom + 20,
        ),
        child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              widget.product.name,
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
            ),
            if (widget.product.sku != null)
              Text(
                'SKU: ${widget.product.sku} · ${widget.product.categoryName ?? ''}',
                style: const TextStyle(fontSize: 12, color: AppColors.muted),
              ),
            const SizedBox(height: 14),
            const Text(
              'Pilih Satuan Jual',
              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: widget.product.units.map((u) {
                final selected = u.id == _selectedUnit.id;
                return ChoiceChip(
                  selected: selected,
                  label: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        '${u.name} (${u.unitSymbol})',
                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                      ),
                      Text(
                        PosFormatters.rupiah(u.sellPrice),
                        style: const TextStyle(fontSize: 12),
                      ),
                    ],
                  ),
                  onSelected: (_) => _selectUnit(u),
                );
              }).toList(),
            ),
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: AppColors.mintSoft,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Text(
                'Harga cache: ${PosFormatters.rupiah(_selectedUnit.sellPrice)} / ${_selectedUnit.unitSymbol}'
                ' · Konversi ${_selectedUnit.deductionQty.toDisplayString()} stok dasar'
                '\nCatatan: Stok & harga final divalidasi ke server saat checkout.',
                style: const TextStyle(fontSize: 12, color: AppColors.forest),
              ),
            ),
            const SizedBox(height: 14),
            const Text('Kuantitas', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            if (_selectedUnit.allowFractionalQty) ...[
              TextField(
                key: const Key('fractional-qty-input'),
                controller: _fractionalCtrl,
                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                onChanged: (_) => setState(() => _error = null),
                decoration: InputDecoration(
                  suffixText: _selectedUnit.unitSymbol,
                  hintText: 'Contoh: 0.5 atau 1.25',
                ),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                children: ['0.25', '0.5', '1', '2']
                    .map(
                      (preset) => ActionChip(
                        label: Text('$preset ${_selectedUnit.unitSymbol}'),
                        onPressed: () => setState(() {
                          _fractionalCtrl.text = preset;
                          _error = null;
                        }),
                      ),
                    )
                    .toList(),
              ),
            ] else
              Row(
                children: [
                  IconButton.outlined(
                    onPressed: _qty.wholePart > 1
                        ? () => setState(() => _qty = DecimalQty.fromMilli(_qty.milliUnits - 1000))
                        : null,
                    icon: const Icon(Icons.remove),
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 20),
                    child: Text(
                      '${_qty.toDisplayString()} ${_selectedUnit.unitSymbol}',
                      style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                    ),
                  ),
                  IconButton.outlined(
                    onPressed: () =>
                        setState(() => _qty = DecimalQty.fromMilli(_qty.milliUnits + 1000)),
                    icon: const Icon(Icons.add),
                  ),
                ],
              ),
            if (_error != null) ...[
              const SizedBox(height: 10),
              Text(_error!, style: const TextStyle(color: AppColors.danger, fontSize: 12)),
            ],
            const SizedBox(height: 16),
            ElevatedButton(
              key: const Key('add-to-cart-confirm'),
              onPressed: _addToCart,
              child: Text(
                'Tambah ke Keranjang · ${PosFormatters.rupiah(effectiveQty.computeSubtotalIdr(_selectedUnit.sellPrice))}',
              ),
            ),
          ],
        ),
      ),
    ),
    );
  }
}
