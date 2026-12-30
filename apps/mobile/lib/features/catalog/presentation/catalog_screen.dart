import 'dart:async';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/errors/api_exception.dart';
import '../../../core/network/connectivity_service.dart';
import '../../../core/network/pos_api_client.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/formatters.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../owner_tools/data/owner_catalog_repository.dart';
import '../../shopping_list/data/shopping_list_repository.dart';
import '../../shopping_list/domain/shopping_note_models.dart';
import '../../sync/presentation/sync_controller.dart';
import '../data/catalog_repository.dart';
import '../domain/catalog_models.dart';
import 'product_detail_sheet.dart';

/// Halaman utama: Buku Harga Digital / Cek Harga Instan + Katalog Kasir.
/// - Bekerja instan dari cache SQLite lokal (online maupun offline).
/// - Menampilkan semua satuan jual (mis. Sachet + Renteng, Bungkus + Dus) langsung di kartu
///   agar orang rumah bisa langsung melihat harga dalam hitungan detik tanpa bingung.
class CatalogScreen extends StatefulWidget {
  const CatalogScreen({
    super.key,
    this.onOpenPriceScanner,
    this.onOpenCashierScanner,
    this.onOpenQuickAddProduct,
  });

  final VoidCallback? onOpenPriceScanner;
  final VoidCallback? onOpenCashierScanner;
  final VoidCallback? onOpenQuickAddProduct;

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
    _debounce = Timer(const Duration(milliseconds: 180), _loadFromCache);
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

  Future<void> _openQuickAddToShopping(ProductWithUnits product) async {
    final shoppingRepo = context.read<ShoppingListRepository?>();
    if (shoppingRepo == null) return;
    final qtyCtrl = TextEditingController(text: '1 dus');
    final noteCtrl = TextEditingController();
    var channel = ShoppingSourceChannel.bengalon;

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlg) => AlertDialog(
          title: Text('Catat Belanja: ${product.name}'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TextField(
                controller: qtyCtrl,
                decoration: const InputDecoration(labelText: 'Jumlah Belanja (mis. 5 dus / 10 rak)'),
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: ShoppingSourceChannel.values
                    .map(
                      (ch) => ChoiceChip(
                        label: Text(ch.label, style: const TextStyle(fontSize: 12)),
                        selected: channel == ch,
                        onSelected: (_) => setDlg(() => channel = ch),
                      ),
                    )
                    .toList(),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: noteCtrl,
                decoration: const InputDecoration(labelText: 'Sales / Catatan (opsional)'),
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Batal')),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(qtyCtrl.text.trim().isNotEmpty),
              child: const Text('Simpan'),
            ),
          ],
        ),
      ),
    );

    if (ok == true && mounted) {
      final isOnline = context.read<ConnectivityService>().isOnline;
      final actorName = context.read<AuthController>().session?.user.fullName ?? 'Keluarga';
      await shoppingRepo.addNote(
        productId: product.id,
        itemName: product.name,
        qtyLabel: qtyCtrl.text.trim(),
        sourceChannel: channel,
        supplierOrNote: noteCtrl.text.trim(),
        actorName: actorName,
        isOnline: isOnline,
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('${product.name} masuk Daftar Belanja (${channel.label}).')),
        );
      }
    }
    qtyCtrl.dispose();
    noteCtrl.dispose();
  }

  Future<void> _openInlineEditPrice(ProductWithUnits product) async {
    final ctrls = {
      for (final u in product.units) u.id: TextEditingController(text: '${u.sellPrice}'),
    };
    var saving = false;
    String? errMsg;

    final updated = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModal) => Padding(
          padding: EdgeInsets.fromLTRB(
            16,
            16,
            16,
            MediaQuery.of(ctx).viewInsets.bottom + 20,
          ),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'Ubah Harga: ${product.name}',
                  style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 12),
                ...product.units.map(
                  (u) => Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: TextField(
                      controller: ctrls[u.id],
                      keyboardType: TextInputType.number,
                      decoration: InputDecoration(labelText: '${u.name} (Rp)'),
                    ),
                  ),
                ),
                if (errMsg != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Text(errMsg!, style: const TextStyle(color: AppColors.danger, fontSize: 12)),
                  ),
                FilledButton(
                  onPressed: saving
                      ? null
                      : () async {
                          setModal(() {
                            saving = true;
                            errMsg = null;
                          });
                          try {
                            final ownerRepo = OwnerCatalogRepository(
                              apiClient: context.read<PosApiClient>(),
                            );
                            for (final u in product.units) {
                              final nextVal = int.tryParse(ctrls[u.id]?.text.trim() ?? '') ?? 0;
                              if (nextVal <= 0) {
                                throw const ApiException(
                                  statusCode: 400,
                                  code: 'VALIDATION_ERROR',
                                  message: 'Semua harga harus lebih dari Rp0.',
                                );
                              }
                              if (nextVal != u.sellPrice) {
                                await ownerRepo.updateUnitSellPrice(
                                  unitId: u.id,
                                  sellPrice: nextVal,
                                );
                              }
                            }
                            if (ctx.mounted) Navigator.of(ctx).pop(true);
                          } on ApiException catch (e) {
                            setModal(() => errMsg = e.userMessage);
                          } finally {
                            setModal(() => saving = false);
                          }
                        },
                  child: Text(saving ? 'Menyimpan...' : 'Simpan Harga Baru'),
                ),
              ],
            ),
          ),
        ),
      ),
    );

    for (final c in ctrls.values) {
      c.dispose();
    }

    if (updated == true && mounted) {
      await _syncAndReload();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Harga ${product.name} diperbarui dan langsung sinkron!')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final sync = context.watch<SyncController>();
    final connectivity = context.watch<ConnectivityService>();
    final isOwner = context.watch<AuthController>().session?.user.isOwner == true;

    return Column(
      children: [
        // Bar Pencarian Cepat + Tombol Scan Cek Harga
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
          child: Column(
            children: [
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      key: const Key('catalog-search-input'),
                      controller: _searchCtrl,
                      onChanged: _onSearchChanged,
                      decoration: InputDecoration(
                        hintText: 'Cek harga: mie, roma, kopi, beras, gula...',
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
                  FilledButton.icon(
                    key: const Key('catalog-scan-shortcut'),
                    onPressed: widget.onOpenPriceScanner ?? widget.onOpenCashierScanner,
                    style: FilledButton.styleFrom(
                      backgroundColor: AppColors.forest,
                      minimumSize: const Size(0, 48),
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                    ),
                    icon: const Icon(Icons.qr_code_scanner, size: 20),
                    label: const Text('Cek Harga'),
                  ),
                ],
              ),
              if (isOwner && widget.onOpenQuickAddProduct != null) ...[
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        key: const Key('owner-quick-add-shortcut'),
                        onPressed: widget.onOpenQuickAddProduct,
                        icon: const Icon(Icons.add_box_outlined, size: 18),
                        label: const Text('Scan / Tambah Barang Baru'),
                      ),
                    ),
                    if (widget.onOpenCashierScanner != null) ...[
                      const SizedBox(width: 8),
                      OutlinedButton.icon(
                        onPressed: widget.onOpenCashierScanner,
                        icon: const Icon(Icons.point_of_sale, size: 18),
                        label: const Text('Scan Kasir'),
                      ),
                    ],
                  ],
                ),
              ],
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
                        ? 'Harga offline · Sync terakhir: ${PosFormatters.witaDateTime(sync.lastSyncAt)}'
                        : 'Update harga: ${PosFormatters.witaDateTime(sync.lastSyncAt)}',
                    style: const TextStyle(fontSize: 11, color: AppColors.muted),
                  ),
                ),
                TextButton(
                  onPressed: sync.isSyncing ? null : _syncAndReload,
                  child: Text(sync.isSyncing ? 'Menyinkron...' : 'Segarkan'),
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
                                const Icon(Icons.sell_outlined, size: 48, color: AppColors.muted),
                                const SizedBox(height: 10),
                                const Text(
                                  'Barang belum ditemukan di daftar harga',
                                  style: TextStyle(fontWeight: FontWeight.w700),
                                ),
                                const SizedBox(height: 6),
                                const Text(
                                  'Tekan Segarkan untuk mengambil daftar harga terbaru dari server.',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(fontSize: 12, color: AppColors.muted),
                                ),
                                const SizedBox(height: 12),
                                Wrap(
                                  spacing: 8,
                                  runSpacing: 8,
                                  alignment: WrapAlignment.center,
                                  children: [
                                    FilledButton.icon(
                                      onPressed: sync.isSyncing ? null : _syncAndReload,
                                      icon: const Icon(Icons.sync),
                                      label: const Text('Segarkan Harga'),
                                    ),
                                    if (isOwner && widget.onOpenQuickAddProduct != null)
                                      OutlinedButton.icon(
                                        onPressed: widget.onOpenQuickAddProduct,
                                        icon: const Icon(Icons.add),
                                        label: const Text('Tambah Barang'),
                                      ),
                                  ],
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
                            separatorBuilder: (_, _) => const SizedBox(height: 10),
                            itemBuilder: (_, index) {
                              final prod = _products[index];
                              final stockQty = prod.primaryUnit?.cachedAvailableBaseQty;
                              return Card(
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(16),
                                  onTap: () => _openUnitPicker(prod),
                                  child: Padding(
                                    padding: const EdgeInsets.all(14),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            Expanded(
                                              child: Column(
                                                crossAxisAlignment: CrossAxisAlignment.start,
                                                children: [
                                                  Text(
                                                    prod.name,
                                                    style: const TextStyle(
                                                      fontSize: 16,
                                                      fontWeight: FontWeight.w800,
                                                    ),
                                                  ),
                                                  const SizedBox(height: 2),
                                                  Text(
                                                    '${prod.categoryName ?? 'Umum'}'
                                                    '${stockQty != null ? ' · Sisa stok: ${stockQty.toDisplayString()}' : ''}',
                                                    style: const TextStyle(
                                                      fontSize: 12,
                                                      color: AppColors.muted,
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            ),
                                            Row(
                                              mainAxisSize: MainAxisSize.min,
                                              children: [
                                                if (isOwner)
                                                  IconButton(
                                                    onPressed: () => _openInlineEditPrice(prod),
                                                    icon: const Icon(
                                                      Icons.edit_outlined,
                                                      size: 20,
                                                      color: AppColors.muted,
                                                    ),
                                                    tooltip: 'Ubah Harga',
                                                  ),
                                                if (context.read<ShoppingListRepository?>() != null)
                                                  IconButton(
                                                    onPressed: () => _openQuickAddToShopping(prod),
                                                    icon: const Icon(
                                                      Icons.playlist_add,
                                                      size: 22,
                                                      color: AppColors.warning,
                                                    ),
                                                    tooltip: 'Masuk Daftar Belanja',
                                                  ),
                                                IconButton(
                                                  onPressed: () => _openUnitPicker(prod),
                                                  icon: const Icon(
                                                    Icons.add_shopping_cart,
                                                    color: AppColors.forest,
                                                  ),
                                                  tooltip: 'Masukkan ke Kasir',
                                                ),
                                              ],
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 8),
                                        // Tampilkan semua harga satuan sekaligus (mis. Sachet + Renteng / Bungkus + Dus)
                                        Wrap(
                                          spacing: 8,
                                          runSpacing: 8,
                                          children: prod.units.map((u) {
                                            return Container(
                                              padding: const EdgeInsets.symmetric(
                                                horizontal: 10,
                                                vertical: 6,
                                              ),
                                              decoration: BoxDecoration(
                                                color: AppColors.mintBg,
                                                borderRadius: BorderRadius.circular(10),
                                                border: Border.all(
                                                  color: AppColors.brand.withValues(alpha: 0.45),
                                                ),
                                              ),
                                              child: Column(
                                                crossAxisAlignment: CrossAxisAlignment.start,
                                                mainAxisSize: MainAxisSize.min,
                                                children: [
                                                  Text(
                                                    u.name,
                                                    style: const TextStyle(
                                                      fontSize: 11,
                                                      fontWeight: FontWeight.w600,
                                                      color: AppColors.muted,
                                                    ),
                                                  ),
                                                  Text(
                                                    PosFormatters.rupiah(u.sellPrice),
                                                    style: const TextStyle(
                                                      fontSize: 15,
                                                      fontWeight: FontWeight.w900,
                                                      color: AppColors.forest,
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            );
                                          }).toList(),
                                        ),
                                      ],
                                    ),
                                  ),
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
