import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/errors/api_exception.dart';
import '../../../core/network/connectivity_service.dart';
import '../../../core/network/pos_api_client.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/formatters.dart';
import '../../catalog/data/catalog_repository.dart';
import '../../catalog/domain/catalog_models.dart';
import '../../scanner/presentation/scanner_screen.dart';
import '../../sync/presentation/sync_controller.dart';
import '../data/owner_catalog_repository.dart';

/// Layar khusus `OWNER` di HP untuk Scan / Cari barang lama lalu cepat:
/// 1) Ubah Harga Jual satuan (tercatat di price_histories & audit_logs)
/// 2) Tambah Stok Barang Masuk (ADJUSTMENT_IN dengan Idempotency-Key).
class QuickPriceStockScreen extends StatefulWidget {
  const QuickPriceStockScreen({super.key});

  @override
  State<QuickPriceStockScreen> createState() => _QuickPriceStockScreenState();
}

class _QuickPriceStockScreenState extends State<QuickPriceStockScreen> {
  late final OwnerCatalogRepository _ownerRepo;
  final _searchCtrl = TextEditingController();
  final _addQtyCtrl = TextEditingController();
  final _addCostCtrl = TextEditingController();
  final Map<String, TextEditingController> _priceCtrls = {};

  List<ProductWithUnits> _results = const [];
  ProductWithUnits? _selected;
  bool _busy = false;
  String? _statusMessage;
  bool _isError = false;

  @override
  void initState() {
    super.initState();
    _ownerRepo = OwnerCatalogRepository(apiClient: context.read<PosApiClient>());
    _searchLocal('');
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    _addQtyCtrl.dispose();
    _addCostCtrl.dispose();
    for (final c in _priceCtrls.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _searchLocal(String q) async {
    final repo = context.read<CatalogRepository>();
    final list = await repo.searchProducts(query: q, limit: 30);
    if (!mounted) return;
    setState(() => _results = list);
  }

  void _selectProduct(ProductWithUnits product) {
    for (final c in _priceCtrls.values) {
      c.dispose();
    }
    _priceCtrls.clear();
    for (final u in product.units) {
      _priceCtrls[u.id] = TextEditingController(text: '${u.sellPrice}');
    }
    _addQtyCtrl.clear();
    _addCostCtrl.clear();
    setState(() {
      _selected = product;
      _statusMessage = null;
      _isError = false;
    });
  }

  Future<void> _scanProduct() async {
    final code = await Navigator.of(context).push<String>(
      MaterialPageRoute<String>(
        builder: (_) => const ScannerScreen(mode: ScannerMode.pickCode),
      ),
    );
    if (code == null || code.trim().isEmpty || !mounted) return;

    final catalogRepo = context.read<CatalogRepository>();
    final isOnline = context.read<ConnectivityService>().isOnline;
    try {
      final lookup = await catalogRepo.lookupByCode(code, isOnline: isOnline);
      if (!mounted) return;
      if (lookup == null) {
        setState(() {
          _isError = true;
          _statusMessage = 'Barcode "$code" belum terdaftar di katalog.';
        });
        return;
      }
      final full = await catalogRepo.getProductById(lookup.productId);
      if (!mounted) return;
      if (full != null) {
        _selectProduct(full);
      } else {
        setState(() {
          _isError = true;
          _statusMessage = 'Sinkronkan katalog terlebih dahulu agar data satuan muncul.';
        });
      }
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _isError = true;
        _statusMessage = e.userMessage;
      });
    }
  }

  Future<void> _saveUnitPrice(CachedProductUnit unit) async {
    final newPrice = int.tryParse(_priceCtrls[unit.id]?.text.trim() ?? '') ?? 0;
    if (newPrice <= 0) {
      setState(() {
        _isError = true;
        _statusMessage = 'Harga baru harus lebih dari Rp0.';
      });
      return;
    }

    setState(() {
      _busy = true;
      _statusMessage = null;
      _isError = false;
    });
    try {
      await _ownerRepo.updateUnitSellPrice(unitId: unit.id, sellPrice: newPrice);
      if (!mounted) return;
      await context.read<SyncController>().syncNow(forceFull: true);
      if (!mounted) return;
      final refreshed = await context.read<CatalogRepository>().getProductById(unit.productId);
      if (refreshed != null && mounted) _selectProduct(refreshed);
      if (!mounted) return;
      setState(() {
        _isError = false;
        _statusMessage =
            'Harga ${unit.name} diperbarui ke ${PosFormatters.rupiah(newPrice)} dan langsung disinkronkan.';
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _isError = true;
        _statusMessage = e.userMessage;
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitAddStock() async {
    final prod = _selected;
    final poolId = prod?.primaryUnit?.stockPoolId;
    if (prod == null || poolId == null) return;

    final qty = double.tryParse(_addQtyCtrl.text.trim().replaceAll(',', '.')) ?? 0;
    if (qty <= 0) {
      setState(() {
        _isError = true;
        _statusMessage = 'Masukkan jumlah stok masuk (> 0).';
      });
      return;
    }
    final costRaw = _addCostCtrl.text.trim().replaceAll(',', '.');
    final unitCost = costRaw.isEmpty ? null : double.tryParse(costRaw);

    setState(() {
      _busy = true;
      _statusMessage = null;
      _isError = false;
    });
    try {
      await _ownerRepo.addIncomingStock(
        stockPoolId: poolId,
        qty: qty,
        unitCost: unitCost,
      );
      if (!mounted) return;
      await context.read<SyncController>().syncNow(forceFull: true);
      if (!mounted) return;
      final refreshed = await context.read<CatalogRepository>().getProductById(prod.id);
      if (refreshed != null && mounted) _selectProduct(refreshed);
      if (!mounted) return;
      setState(() {
        _isError = false;
        _statusMessage = 'Stok ${prod.name} bertambah +$qty dan langsung disinkronkan.';
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _isError = true;
        _statusMessage = e.userMessage;
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitExactStock() async {
    final prod = _selected;
    final poolId = prod?.primaryUnit?.stockPoolId;
    if (prod == null || poolId == null) return;
    final currentStock = (prod.primaryUnit?.cachedAvailableBaseQty.milliUnits ?? 0) / 1000.0;
    final targetQty = double.tryParse(_addQtyCtrl.text.trim().replaceAll(',', '.'));
    if (targetQty == null || targetQty < 0) {
      setState(() {
        _isError = true;
        _statusMessage = 'Masukkan angka stok fisik yang benar (>= 0).';
      });
      return;
    }

    setState(() {
      _busy = true;
      _statusMessage = null;
      _isError = false;
    });
    try {
      await _ownerRepo.adjustStockExact(
        stockPoolId: poolId,
        currentQty: currentStock,
        targetQty: targetQty,
        reason: 'Koreksi stok tepat dari menu Ubah Harga & Stok HP',
      );
      if (!mounted) return;
      await context.read<SyncController>().syncNow(forceFull: true);
      if (!mounted) return;
      final refreshed = await context.read<CatalogRepository>().getProductById(prod.id);
      if (refreshed != null && mounted) _selectProduct(refreshed);
      if (!mounted) return;
      setState(() {
        _isError = false;
        _statusMessage = 'Stok ${prod.name} dikoreksi menjadi $targetQty dan langsung disinkronkan.';
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _isError = true;
        _statusMessage = e.userMessage;
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final prod = _selected;
    return Scaffold(
      appBar: AppBar(title: const Text('Ubah Harga & Tambah Stok')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _searchCtrl,
                  onChanged: _searchLocal,
                  decoration: const InputDecoration(
                    hintText: 'Cari nama barang...',
                    prefixIcon: Icon(Icons.search),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              FilledButton.icon(
                onPressed: _scanProduct,
                icon: const Icon(Icons.qr_code_scanner, size: 18),
                label: const Text('Scan'),
              ),
            ],
          ),
          if (_statusMessage != null) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: _isError ? AppColors.dangerBg : AppColors.mintBg,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                _statusMessage!,
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: _isError ? AppColors.danger : AppColors.forest,
                ),
              ),
            ),
          ],
          const SizedBox(height: 12),
          if (prod != null) ...[
            Card(
              color: AppColors.mintBg,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                prod.name,
                                style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                              ),
                              Text(
                                'Sisa stok: ${prod.primaryUnit?.cachedAvailableBaseQty.toDisplayString() ?? '0'}',
                                style: const TextStyle(fontSize: 12, color: AppColors.muted),
                              ),
                            ],
                          ),
                        ),
                        TextButton(
                          onPressed: () => setState(() => _selected = null),
                          child: const Text('Ganti Barang'),
                        ),
                      ],
                    ),
                    const Divider(height: 20),
                    const Text(
                      'Ubah Harga Jual per Satuan',
                      style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
                    ),
                    const SizedBox(height: 8),
                    ...prod.units.map((u) {
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Row(
                          children: [
                            Expanded(
                              child: TextField(
                                controller: _priceCtrls[u.id],
                                keyboardType: TextInputType.number,
                                decoration: InputDecoration(
                                  labelText: '${u.name} (Rp)',
                                  filled: true,
                                  fillColor: Colors.white,
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            FilledButton(
                              onPressed: _busy ? null : () => _saveUnitPrice(u),
                              child: const Text('Simpan'),
                            ),
                          ],
                        ),
                      );
                    }),
                    const Divider(height: 20),
                    const Text(
                      'Atur / Koreksi Stok (dalam satuan terkecil)',
                      style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Sisa sekarang: ${prod.primaryUnit?.cachedAvailableBaseQty.toDisplayString() ?? '0'} ${prod.primaryUnit?.unitSymbol ?? 'pcs'}. '
                      'Modal Agen = harga kulakan dari agen (bukan harga jual), boleh kosong.',
                      style: const TextStyle(fontSize: 12, color: AppColors.muted),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _addQtyCtrl,
                            keyboardType: const TextInputType.numberWithOptions(decimal: true),
                            decoration: InputDecoration(
                              labelText:
                                  'Jumlah (${prod.primaryUnit?.unitSymbol ?? 'pcs'})',
                              filled: true,
                              fillColor: Colors.white,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: TextField(
                            controller: _addCostCtrl,
                            keyboardType: TextInputType.number,
                            decoration: const InputDecoration(
                              labelText: 'Modal Agen (opsional)',
                              filled: true,
                              fillColor: Colors.white,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: FilledButton.icon(
                            onPressed: _busy ? null : _submitAddStock,
                            icon: const Icon(Icons.add_circle_outline, size: 18),
                            label: const Text('+ Tambah Masuk'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: _busy ? null : _submitExactStock,
                            icon: const Icon(Icons.tune, size: 18),
                            label: const Text('= Koreksi Tepat'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ] else ...[
            const Text(
              'Pilih barang untuk ubah harga atau tambah stok:',
              style: TextStyle(fontSize: 12, color: AppColors.muted, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 8),
            ..._results.map(
              (p) => Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: ListTile(
                  title: Text(p.name, style: const TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: Text(
                    p.units.map((u) => '${u.name}: ${PosFormatters.rupiah(u.sellPrice)}').join(' · '),
                    style: const TextStyle(fontSize: 12),
                  ),
                  trailing: const Icon(Icons.edit_outlined),
                  onTap: () => _selectProduct(p),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
