import 'dart:async';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/network/connectivity_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/formatters.dart';
import '../../sync/presentation/sync_controller.dart';
import '../data/catalog_repository.dart';
import '../domain/catalog_models.dart';
import 'product_detail_sheet.dart';

class CatalogScreen extends StatefulWidget {
  const CatalogScreen({super.key, this.onOpenScanner});

  final VoidCallback? onOpenScanner;

  @override
  State<CatalogScreen> createState() => _CatalogScreenState();
}

class _CatalogScreenState extends State<CatalogScreen> {
  final _searchCtrl = TextEditingController();
  Timer? _debounce;
  List<CachedCategory> _categories = const [];
  List<ProductWithUnits> _products = const [];
  String? _selectedCategoryId;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadFromCache();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadFromCache() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final repo = context.read<CatalogRepository>();
      final cats = await repo.listActiveCategories();
      final prods = await repo.searchProducts(
        query: _searchCtrl.text,
        categoryId: _selectedCategoryId,
      );
      if (!mounted) return;
      setState(() {
        _categories = cats;
        _products = prods;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = 'Gagal membaca cache katalog lokal: $e');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _syncAndReload() async {
    final sync = context.read<SyncController>();
    await sync.syncNow();
    await _loadFromCache();
  }

  void _onSearchChanged(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 220), _loadFromCache);
  }

  Future<void> _openUnitPicker(ProductWithUnits product) async {
    await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (_) => ProductDetailSheet(product: product),
    );
  }

  @override
  Widget build(BuildContext context) {
    final sync = context.watch<SyncController>();
    final connectivity = context.watch<ConnectivityService>();

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  key: const Key('catalog-search-input'),
                  controller: _searchCtrl,
                  onChanged: _onSearchChanged,
                  decoration: InputDecoration(
                    hintText: 'Cari nama produk, SKU, atau kode...',
                    prefixIcon: const Icon(Icons.search),
                    suffixIcon: _searchCtrl.text.isNotEmpty
                        ? IconButton(
                            onPressed: () {
                              _searchCtrl.clear();
                              _loadFromCache();
                            },
                            icon: const Icon(Icons.close),
                          )
                        : null,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              IconButton.filled(
                key: const Key('catalog-scan-shortcut'),
                onPressed: widget.onOpenScanner,
                style: IconButton.styleFrom(
                  backgroundColor: AppColors.forest,
                  minimumSize: const Size(48, 48),
                ),
                icon: const Icon(Icons.qr_code_scanner, color: Colors.white),
                tooltip: 'Scan Barcode / QR',
              ),
            ],
          ),
        ),
        if (connectivity.isOffline || sync.lastSyncAt != null)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 2),
            child: Row(
              children: [
                Icon(
                  connectivity.isOffline ? Icons.cloud_off : Icons.cloud_done_outlined,
                  size: 14,
                  color: connectivity.isOffline ? AppColors.warning : AppColors.brandDark,
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    connectivity.isOffline
                        ? 'Data cache lokal · Sync terakhir: ${PosFormatters.witaDateTime(sync.lastSyncAt)}'
                        : 'Sinkronisasi terakhir: ${PosFormatters.witaDateTime(sync.lastSyncAt)}',
                    style: const TextStyle(fontSize: 11, color: AppColors.muted),
                  ),
                ),
                TextButton(
                  onPressed: sync.isSyncing ? null : _syncAndReload,
                  child: Text(sync.isSyncing ? 'Menyinkron...' : 'Sinkron'),
                ),
              ],
            ),
          ),
        if (_categories.isNotEmpty)
          SizedBox(
            height: 44,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              children: [
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: const Text('Semua'),
                    selected: _selectedCategoryId == null,
                    onSelected: (_) {
                      setState(() => _selectedCategoryId = null);
                      _loadFromCache();
                    },
                  ),
                ),
                ..._categories.map(
                  (c) => Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: Text(c.name),
                      selected: _selectedCategoryId == c.id,
                      onSelected: (_) {
                        setState(() => _selectedCategoryId = c.id);
                        _loadFromCache();
                      },
                    ),
                  ),
                ),
              ],
            ),
          ),
        const SizedBox(height: 6),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Text(_error!, textAlign: TextAlign.center),
                      ),
                    )
                  : _products.isEmpty
                      ? Center(
                          child: Padding(
                            padding: const EdgeInsets.all(24),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(Icons.inventory_2_outlined, size: 48, color: AppColors.muted),
                                const SizedBox(height: 10),
                                const Text(
                                  'Produk belum ditemukan di cache lokal',
                                  style: TextStyle(fontWeight: FontWeight.w700),
                                ),
                                const SizedBox(height: 6),
                                const Text(
                                  'Tekan Sinkron untuk mengambil katalog terbaru dari server.',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(fontSize: 12, color: AppColors.muted),
                                ),
                                const SizedBox(height: 12),
                                FilledButton.icon(
                                  onPressed: sync.isSyncing ? null : _syncAndReload,
                                  icon: const Icon(Icons.sync),
                                  label: const Text('Sinkron Katalog'),
                                ),
                              ],
                            ),
                          ),
                        )
                      : RefreshIndicator(
                          onRefresh: _syncAndReload,
                          child: ListView.separated(
                            padding: const EdgeInsets.fromLTRB(16, 4, 16, 20),
                            itemCount: _products.length,
                            separatorBuilder: (_, _) => const SizedBox(height: 8),
                            itemBuilder: (_, index) {
                              final prod = _products[index];
                              final unit = prod.primaryUnit;
                              return Card(
                                child: ListTile(
                                  contentPadding: const EdgeInsets.symmetric(
                                    horizontal: 14,
                                    vertical: 6,
                                  ),
                                  title: Text(
                                    prod.name,
                                    style: const TextStyle(fontWeight: FontWeight.w700),
                                  ),
                                  subtitle: Text(
                                    '${prod.categoryName ?? ''} · '
                                    '${prod.units.length} satuan'
                                    '${unit != null ? ' · Mulai ${PosFormatters.rupiah(unit.sellPrice)}/${unit.unitSymbol}' : ''}',
                                    style: const TextStyle(fontSize: 12),
                                  ),
                                  trailing: const Icon(Icons.add_shopping_cart, color: AppColors.forest),
                                  onTap: () => _openUnitPicker(prod),
                                ),
                              );
                            },
                          ),
                        ),
        ),
      ],
    );
  }
}
