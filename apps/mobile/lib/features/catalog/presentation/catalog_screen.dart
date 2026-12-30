import 'dart:async';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/errors/api_exception.dart';
import '../../../core/network/connectivity_service.dart';
import '../../../core/network/pos_api_client.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/theme/ui_feedback.dart';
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

  Future<void> _syncAndReload({bool forceFull = true}) async {
    final sync = context.read<SyncController>();
    await sync.syncNow(forceFull: forceFull);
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
        PosHaptics.success();
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('${product.name} masuk Daftar Belanja (${channel.label}).')),
        );
      }
    }
    qtyCtrl.dispose();
    noteCtrl.dispose();
  }

  String _formatPackChipLabel(CachedProductUnit u, String baseSymbol) {
    final cleanName = u.name.replaceAll(RegExp(r'\s*\([^)]*\)\s*'), '').trim();
    return '+ $cleanName (${u.deductionQty.toDisplayString()} $baseSymbol)';
  }

  Future<void> _openQuickRestock(ProductWithUnits product) async {
    final poolId = product.primaryUnit?.stockPoolId;
    if (poolId == null) return;
    final baseSymbol = product.primaryUnit?.unitSymbol ?? 'pcs';
    final currentStock = (product.primaryUnit?.cachedAvailableBaseQty.milliUnits ?? 0) / 1000.0;
    final currentStockText = product.primaryUnit?.cachedAvailableBaseQty.toDisplayString() ?? '0';

    var mode = 'add'; // 'add' | 'exact'
    final qtyCtrl = TextEditingController();
    final costCtrl = TextEditingController();
    var saving = false;
    String? errMsg;

    final packUnits = product.units.where((u) => u.deductionQty.milliUnits > 1000).toList();

    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(
        top: false,
        child: StatefulBuilder(
          builder: (ctx, setModal) => Padding(
            padding: EdgeInsets.fromLTRB(
              AppSpacing.md,
              AppSpacing.xs,
              AppSpacing.md,
              MediaQuery.of(ctx).viewInsets.bottom + AppSpacing.md,
            ),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text('Atur / Koreksi Stok: ${product.name}', style: AppText.sectionTitle),
                  const SizedBox(height: AppSpacing.xxs),
                  Text(
                    'Stok sekarang: $currentStockText $baseSymbol (satuan terkecil).',
                    style: AppText.caption,
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  Row(
                    children: [
                      Expanded(
                        child: ChoiceChip(
                          label: const Center(child: Text('+ Tambah Masuk')),
                          selected: mode == 'add',
                          onSelected: (_) {
                            PosHaptics.tap();
                            setModal(() {
                              mode = 'add';
                              qtyCtrl.clear();
                              errMsg = null;
                            });
                          },
                        ),
                      ),
                      const SizedBox(width: AppSpacing.xs),
                      Expanded(
                        child: ChoiceChip(
                          label: const Center(child: Text('= Koreksi Stok Tepat')),
                          selected: mode == 'exact',
                          onSelected: (_) {
                            PosHaptics.tap();
                            setModal(() {
                              mode = 'exact';
                              qtyCtrl.text = currentStockText;
                              errMsg = null;
                            });
                          },
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  Text(
                    mode == 'add'
                        ? 'Untuk barang kulakan baru datang (angka ditambahkan ke stok sekarang).'
                        : 'Untuk memperbaiki salah input (mis. 37000 jadi 10). Ketik jumlah stok fisik yang benar.',
                    style: AppText.caption,
                  ),
                  if (packUnits.isNotEmpty) ...[
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      mode == 'add' ? 'Tambah cepat sesuai kemasan:' : 'Hitung cepat sesuai kemasan:',
                      style: AppText.label,
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Wrap(
                      spacing: AppSpacing.xs,
                      runSpacing: AppSpacing.xs,
                      children: packUnits
                          .map(
                            (u) => ActionChip(
                              label: Text(
                                _formatPackChipLabel(u, baseSymbol),
                                style: AppText.label,
                              ),
                              onPressed: () {
                                PosHaptics.tap();
                                final cur =
                                    double.tryParse(qtyCtrl.text.trim().replaceAll(',', '.')) ?? 0;
                                final step = u.deductionQty.milliUnits / 1000.0;
                                final next = cur + step;
                                qtyCtrl.text = next == next.roundToDouble()
                                    ? '${next.round()}'
                                    : next.toStringAsFixed(2);
                              },
                            ),
                          )
                          .toList(),
                    ),
                  ],
                  const SizedBox(height: AppSpacing.sm),
                  TextField(
                    controller: qtyCtrl,
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    decoration: InputDecoration(
                      labelText: mode == 'add'
                          ? 'Jumlah Stok Masuk ($baseSymbol) *'
                          : 'Stok Fisik yang Benar ($baseSymbol) *',
                      hintText: mode == 'add' ? 'Contoh: 300' : 'Contoh: 10 atau 300',
                    ),
                  ),
                  if (mode == 'add') ...[
                    const SizedBox(height: AppSpacing.sm),
                    TextField(
                      controller: costCtrl,
                      keyboardType: TextInputType.number,
                      decoration: InputDecoration(
                        labelText: 'Modal / Beli di Agen per $baseSymbol (Rp, opsional)',
                        hintText: 'Kosongkan jika modal agen tidak berubah',
                        helperText: 'Ini harga beli dari agen (BUKAN harga jual ke pembeli).',
                        helperMaxLines: 2,
                      ),
                    ),
                  ],
                  if (errMsg != null) ...[
                    const SizedBox(height: AppSpacing.xs),
                    Text(errMsg!, style: AppText.caption.copyWith(color: AppColors.danger)),
                  ],
                  const SizedBox(height: AppSpacing.md),
                  FilledButton(
                    onPressed: saving
                        ? null
                        : () async {
                            final qtyVal =
                                double.tryParse(qtyCtrl.text.trim().replaceAll(',', '.'));
                            if (mode == 'add' && (qtyVal == null || qtyVal <= 0)) {
                              setModal(() => errMsg = 'Masukkan jumlah stok masuk (> 0).');
                              return;
                            }
                            if (mode == 'exact' && (qtyVal == null || qtyVal < 0)) {
                              setModal(() => errMsg = 'Masukkan stok fisik yang benar (minimal 0).');
                              return;
                            }
                            final costVal = costCtrl.text.trim().isEmpty
                                ? null
                                : double.tryParse(costCtrl.text.trim().replaceAll(',', '.'));
                            setModal(() {
                              saving = true;
                              errMsg = null;
                            });
                            try {
                              final ownerRepo = OwnerCatalogRepository(
                                apiClient: context.read<PosApiClient>(),
                              );
                              if (mode == 'exact') {
                                await ownerRepo.adjustStockExact(
                                  stockPoolId: poolId,
                                  currentQty: currentStock,
                                  targetQty: qtyVal!,
                                  reason: 'Koreksi stok tepat dari Cek Harga HP',
                                );
                              } else {
                                await ownerRepo.addIncomingStock(
                                  stockPoolId: poolId,
                                  qty: qtyVal!,
                                  unitCost: costVal,
                                  reason: 'Isi stok masuk cepat dari Cek Harga HP',
                                );
                              }
                              if (ctx.mounted) Navigator.of(ctx).pop(true);
                            } on ApiException catch (e) {
                              setModal(() {
                                saving = false;
                                errMsg = e.userMessage;
                              });
                            } catch (e) {
                              setModal(() {
                                saving = false;
                                errMsg = 'Gagal menyimpan stok: $e';
                              });
                            }
                          },
                    child: Text(
                      saving
                          ? 'Menyimpan...'
                          : (mode == 'exact' ? 'Simpan Koreksi Stok' : 'Simpan Tambah Stok'),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );

    qtyCtrl.dispose();
    costCtrl.dispose();

    if (ok == true && mounted) {
      PosHaptics.success();
      await _syncAndReload();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              mode == 'exact'
                  ? 'Stok ${product.name} berhasil dikoreksi dan sinkron!'
                  : 'Stok ${product.name} berhasil ditambahkan dan sinkron!',
            ),
          ),
        );
      }
    }
  }

  Future<void> _openInlineEditPrice(ProductWithUnits product) async {
    final nameCtrl = TextEditingController(text: product.name);
    final ctrls = {
      for (final u in product.units) u.id: TextEditingController(text: '${u.sellPrice}'),
    };
    var selectedCategoryId = product.categoryId;
    var webVisibleChoice = true; // default aktif jika Owner memilih mengubah visibilitas
    var changeWebVisibility = false;
    var saving = false;
    String? errMsg;

    final updated = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(
        top: false,
        child: StatefulBuilder(
          builder: (ctx, setModal) => Padding(
            padding: EdgeInsets.fromLTRB(
              AppSpacing.md,
              AppSpacing.xs,
              AppSpacing.md,
              MediaQuery.of(ctx).viewInsets.bottom + AppSpacing.md,
            ),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text('Edit Barang & Harga', style: AppText.sectionTitle),
                  const SizedBox(height: AppSpacing.sm),
                  TextField(
                    controller: nameCtrl,
                    decoration: const InputDecoration(labelText: 'Nama Barang'),
                  ),
                  if (_categories.isNotEmpty) ...[
                    const SizedBox(height: AppSpacing.sm),
                    DropdownButtonFormField<String>(
                      initialValue: _categories.any((c) => c.id == selectedCategoryId)
                          ? selectedCategoryId
                          : _categories.first.id,
                      decoration: const InputDecoration(labelText: 'Kategori'),
                      items: _categories
                          .map((c) => DropdownMenuItem(value: c.id, child: Text(c.name)))
                          .toList(),
                      onChanged: (v) {
                        if (v != null) setModal(() => selectedCategoryId = v);
                      },
                    ),
                  ],
                  const SizedBox(height: AppSpacing.sm),
                  const Text('Harga Jual ke Pembeli (Rp)', style: AppText.label),
                  const SizedBox(height: AppSpacing.xs),
                  ...product.units.map(
                    (u) => Padding(
                      padding: const EdgeInsets.only(bottom: AppSpacing.xs),
                      child: TextField(
                        controller: ctrls[u.id],
                        keyboardType: TextInputType.number,
                        decoration: InputDecoration(labelText: '${u.name} (Rp)'),
                      ),
                    ),
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text(
                      'Atur Tampil di Website Pelanggan',
                      style: AppText.label,
                    ),
                    subtitle: Text(
                      changeWebVisibility
                          ? (webVisibleChoice
                              ? 'Akan DITAMPILKAN di katalog website pelanggan.'
                              : 'Akan DISEMBUNYIKAN dari website (hanya Cek Harga & Kasir).')
                          : 'Aktifkan tombol ini jika ingin mengubah status tampil di website.',
                      style: AppText.caption,
                    ),
                    value: changeWebVisibility,
                    onChanged: (v) => setModal(() => changeWebVisibility = v),
                  ),
                  if (changeWebVisibility)
                    Row(
                      children: [
                        Expanded(
                          child: ChoiceChip(
                            label: const Center(child: Text('Tampilkan di Web')),
                            selected: webVisibleChoice,
                            onSelected: (_) => setModal(() => webVisibleChoice = true),
                          ),
                        ),
                        const SizedBox(width: AppSpacing.xs),
                        Expanded(
                          child: ChoiceChip(
                            label: const Center(child: Text('Sembunyikan (Internal)')),
                            selected: !webVisibleChoice,
                            onSelected: (_) => setModal(() => webVisibleChoice = false),
                          ),
                        ),
                      ],
                    ),
                  if (errMsg != null)
                    Padding(
                      padding: const EdgeInsets.only(top: AppSpacing.xs, bottom: AppSpacing.xs),
                      child: Text(errMsg!, style: AppText.caption.copyWith(color: AppColors.danger)),
                    ),
                  const SizedBox(height: AppSpacing.sm),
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
                              final trimmedName = nameCtrl.text.trim();
                              if (trimmedName.isEmpty) {
                                throw const ApiException(
                                  statusCode: 400,
                                  code: 'VALIDATION_ERROR',
                                  message: 'Nama barang tidak boleh kosong.',
                                );
                              }
                              if (trimmedName != product.name ||
                                  selectedCategoryId != product.categoryId) {
                                await ownerRepo.updateProductBasics(
                                  productId: product.id,
                                  name: trimmedName,
                                  categoryId: selectedCategoryId,
                                );
                              }
                              for (final u in product.units) {
                                final nextVal = int.tryParse(ctrls[u.id]?.text.trim() ?? '') ?? 0;
                                if (nextVal <= 0) {
                                  throw const ApiException(
                                    statusCode: 400,
                                    code: 'VALIDATION_ERROR',
                                    message: 'Semua harga jual harus lebih dari Rp0.',
                                  );
                                }
                                if (nextVal != u.sellPrice) {
                                  await ownerRepo.updateUnitSellPrice(
                                    unitId: u.id,
                                    sellPrice: nextVal,
                                  );
                                }
                                if (changeWebVisibility) {
                                  await ownerRepo.setUnitWebVisibility(
                                    unitId: u.id,
                                    isWebVisible: webVisibleChoice,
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
                    child: Text(saving ? 'Menyimpan...' : 'Simpan Perubahan'),
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  TextButton.icon(
                    onPressed: saving
                        ? null
                        : () async {
                            final confirm = await showDialog<bool>(
                              context: ctx,
                              builder: (dCtx) => AlertDialog(
                                title: const Text('Nonaktifkan Barang?'),
                                content: Text(
                                  '"${product.name}" akan disembunyikan dari Cek Harga, Kasir, dan Website (riwayat transaksi tetap aman).',
                                ),
                                actions: [
                                  TextButton(
                                    onPressed: () => Navigator.of(dCtx).pop(false),
                                    child: const Text('Batal'),
                                  ),
                                  FilledButton(
                                    style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
                                    onPressed: () => Navigator.of(dCtx).pop(true),
                                    child: const Text('Ya, Nonaktifkan'),
                                  ),
                                ],
                              ),
                            );
                            if (confirm != true || !ctx.mounted) return;
                            setModal(() => saving = true);
                            try {
                              final ownerRepo = OwnerCatalogRepository(
                                apiClient: ctx.read<PosApiClient>(),
                              );
                              await ownerRepo.updateProductBasics(
                                productId: product.id,
                                isActive: false,
                              );
                              if (ctx.mounted) Navigator.of(ctx).pop(true);
                            } on ApiException catch (e) {
                              setModal(() {
                                saving = false;
                                errMsg = e.userMessage;
                              });
                            }
                          },
                    icon: const Icon(Icons.archive_outlined, color: AppColors.warning, size: 18),
                    label: const Text(
                      'Nonaktifkan / Arsipkan Barang',
                      style: TextStyle(color: AppColors.warning),
                    ),
                  ),
                  TextButton.icon(
                    onPressed: saving
                        ? null
                        : () async {
                            final confirm = await showDialog<bool>(
                              context: ctx,
                              builder: (dCtx) => AlertDialog(
                                title: const Text('Hapus Permanen Barang?'),
                                content: Text(
                                  '"${product.name}" beserta seluruh satuan, stok, dan fotonya akan DIHAPUS PERMANEN dari database (tidak bisa dikembalikan). Barang yang sudah pernah dipakai transaksi akan otomatis dilindungi.',
                                ),
                                actions: [
                                  TextButton(
                                    onPressed: () => Navigator.of(dCtx).pop(false),
                                    child: const Text('Batal'),
                                  ),
                                  FilledButton(
                                    style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
                                    onPressed: () => Navigator.of(dCtx).pop(true),
                                    child: const Text('Ya, Hapus Permanen'),
                                  ),
                                ],
                              ),
                            );
                            if (confirm != true || !ctx.mounted) return;
                            setModal(() {
                              saving = true;
                              errMsg = null;
                            });
                            try {
                              final ownerRepo = OwnerCatalogRepository(
                                apiClient: ctx.read<PosApiClient>(),
                              );
                              await ownerRepo.hardDeleteProduct(product.id);
                              if (ctx.mounted) Navigator.of(ctx).pop(true);
                            } on ApiException catch (e) {
                              setModal(() {
                                saving = false;
                                errMsg = e.userMessage;
                              });
                            }
                          },
                    icon: const Icon(Icons.delete_forever_outlined, color: AppColors.danger, size: 18),
                    label: const Text(
                      'Hapus Permanen (Hard Delete)',
                      style: TextStyle(color: AppColors.danger, fontWeight: FontWeight.w700),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );

    nameCtrl.dispose();
    for (final c in ctrls.values) {
      c.dispose();
    }

    if (updated == true && mounted) {
      PosHaptics.success();
      await _syncAndReload(forceFull: true);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Data ${product.name} diperbarui dan langsung sinkron!')),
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
        // Bar Pencarian Ringkas (Hierarki bersih tanpa duplikasi tombol scan di atas)
        Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            AppSpacing.sm,
            AppSpacing.md,
            AppSpacing.xs,
          ),
          child: TextField(
            key: const Key('catalog-search-input'),
            controller: _searchCtrl,
            onChanged: _onSearchChanged,
            decoration: InputDecoration(
              hintText: 'Cari nama barang: mie, telur, kopi, beras, thinwall...',
              prefixIcon: const Icon(Icons.search),
              suffixIcon: _searchCtrl.text.isNotEmpty
                  ? IconButton(
                      onPressed: () {
                        PosHaptics.tap();
                        _searchCtrl.clear();
                        _loadFromCache();
                      },
                      icon: const Icon(Icons.close),
                    )
                  : null,
            ),
          ),
        ),
        if (connectivity.isOffline || sync.lastSyncAt != null)
          Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.md,
              vertical: AppSpacing.xxs,
            ),
            child: Row(
              children: [
                Icon(
                  connectivity.isOffline ? Icons.cloud_off : Icons.cloud_done_outlined,
                  size: 16,
                  color: connectivity.isOffline ? AppColors.warning : AppColors.success,
                ),
                const SizedBox(width: AppSpacing.xs),
                Expanded(
                  child: Text(
                    connectivity.isOffline
                        ? 'Harga offline · Sync: ${PosFormatters.witaDateTime(sync.lastSyncAt)}'
                        : 'Update harga: ${PosFormatters.witaDateTime(sync.lastSyncAt)}',
                    style: AppText.caption,
                  ),
                ),
                TextButton(
                  onPressed: sync.isSyncing
                      ? null
                      : () {
                          PosHaptics.tap();
                          _syncAndReload();
                        },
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
              padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
              children: [
                Padding(
                  padding: const EdgeInsets.only(right: AppSpacing.xs),
                  child: ChoiceChip(
                    label: const Text('Semua'),
                    selected: _selectedCategoryId == null,
                    onSelected: (_) {
                      PosHaptics.tap();
                      setState(() => _selectedCategoryId = null);
                      _loadFromCache();
                    },
                  ),
                ),
                ..._categories.map(
                  (c) => Padding(
                    padding: const EdgeInsets.only(right: AppSpacing.xs),
                    child: ChoiceChip(
                      label: Text(c.name),
                      selected: _selectedCategoryId == c.id,
                      onSelected: (_) {
                        PosHaptics.tap();
                        setState(() => _selectedCategoryId = c.id);
                        _loadFromCache();
                      },
                    ),
                  ),
                ),
              ],
            ),
          ),
        const SizedBox(height: AppSpacing.xs),
        Expanded(
          child: _loading
              ? const SkeletonCardList()
              : _error != null
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(AppSpacing.xl),
                        child: Text(_error!, textAlign: TextAlign.center, style: AppText.body),
                      ),
                    )
                  : _products.isEmpty
                      ? Center(
                          child: Padding(
                            padding: const EdgeInsets.all(AppSpacing.xl),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(Icons.sell_outlined, size: 48, color: AppColors.muted),
                                const SizedBox(height: AppSpacing.sm),
                                const Text(
                                  'Barang belum ditemukan di daftar harga',
                                  style: AppText.sectionTitle,
                                  textAlign: TextAlign.center,
                                ),
                                const SizedBox(height: AppSpacing.xs),
                                const Text(
                                  'Tekan Segarkan untuk mengambil daftar harga terbaru dari server.',
                                  textAlign: TextAlign.center,
                                  style: AppText.bodyMuted,
                                ),
                                const SizedBox(height: AppSpacing.md),
                                Wrap(
                                  spacing: AppSpacing.xs,
                                  runSpacing: AppSpacing.xs,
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
                            padding: const EdgeInsets.fromLTRB(
                              AppSpacing.md,
                              AppSpacing.xxs,
                              AppSpacing.md,
                              AppSpacing.md,
                            ),
                            itemCount: _products.length,
                            separatorBuilder: (_, _) => const SizedBox(height: AppSpacing.sm),
                            itemBuilder: (_, index) {
                              final prod = _products[index];
                              final stockQty = prod.primaryUnit?.cachedAvailableBaseQty;
                              return Card(
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(AppRadius.lg),
                                  onTap: () {
                                    PosHaptics.tap();
                                    _openUnitPicker(prod);
                                  },
                                  child: Padding(
                                    padding: const EdgeInsets.all(AppSpacing.md),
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
                                                  Text(prod.name, style: AppText.cardTitle),
                                                  const SizedBox(height: AppSpacing.xxs),
                                                  Text(
                                                    '${prod.categoryName ?? 'Umum'}'
                                                    '${stockQty != null ? ' · Sisa stok: ${stockQty.toDisplayString()}' : ''}',
                                                    style: stockQty != null && stockQty.milliUnits <= 0
                                                        ? AppText.label.copyWith(color: AppColors.danger)
                                                        : AppText.caption,
                                                  ),
                                                  if (isOwner && stockQty != null && stockQty.milliUnits <= 0)
                                                    Padding(
                                                      padding: const EdgeInsets.only(top: AppSpacing.xxs),
                                                      child: InkWell(
                                                        onTap: () {
                                                          PosHaptics.tap();
                                                          _openQuickRestock(prod);
                                                        },
                                                        borderRadius: BorderRadius.circular(AppRadius.sm),
                                                        child: Container(
                                                          padding: const EdgeInsets.symmetric(
                                                            horizontal: AppSpacing.xs,
                                                            vertical: AppSpacing.xxs,
                                                          ),
                                                          decoration: BoxDecoration(
                                                            color: AppColors.dangerBg,
                                                            borderRadius: BorderRadius.circular(AppRadius.sm),
                                                            border: Border.all(
                                                              color: AppColors.danger.withValues(alpha: 0.4),
                                                            ),
                                                          ),
                                                          child: Text(
                                                            'Stok Habis · Ketuk Isi Stok',
                                                            style: AppText.label.copyWith(color: AppColors.danger),
                                                          ),
                                                        ),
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
                                                    onPressed: () {
                                                      PosHaptics.tap();
                                                      _openQuickRestock(prod);
                                                    },
                                                    icon: const Icon(
                                                      Icons.add_box_outlined,
                                                      size: 20,
                                                      color: AppColors.success,
                                                    ),
                                                    tooltip: 'Isi / Tambah Stok',
                                                  ),
                                                if (isOwner)
                                                  IconButton(
                                                    onPressed: () {
                                                      PosHaptics.tap();
                                                      _openInlineEditPrice(prod);
                                                    },
                                                    icon: const Icon(
                                                      Icons.edit_outlined,
                                                      size: 20,
                                                      color: AppColors.inkSoft,
                                                    ),
                                                    tooltip: 'Ubah Harga',
                                                  ),
                                                if (context.read<ShoppingListRepository?>() != null)
                                                  IconButton(
                                                    onPressed: () {
                                                      PosHaptics.tap();
                                                      _openQuickAddToShopping(prod);
                                                    },
                                                    icon: const Icon(
                                                      Icons.playlist_add,
                                                      size: 22,
                                                      color: AppColors.info,
                                                    ),
                                                    tooltip: 'Masuk Daftar Belanja',
                                                  ),
                                                IconButton(
                                                  onPressed: () {
                                                    PosHaptics.tap();
                                                    _openUnitPicker(prod);
                                                  },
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
                                        const SizedBox(height: AppSpacing.sm),
                                        // Tampilkan semua harga satuan dengan angka tabular besar mudah dibaca
                                        Wrap(
                                          spacing: AppSpacing.xs,
                                          runSpacing: AppSpacing.xs,
                                          children: prod.units.map((u) {
                                            return Container(
                                              padding: const EdgeInsets.symmetric(
                                                horizontal: AppSpacing.sm,
                                                vertical: AppSpacing.xs,
                                              ),
                                              decoration: BoxDecoration(
                                                color: AppColors.mintBg,
                                                borderRadius: BorderRadius.circular(AppRadius.md),
                                                border: Border.all(
                                                  color: AppColors.brand.withValues(alpha: 0.45),
                                                ),
                                              ),
                                              child: Column(
                                                crossAxisAlignment: CrossAxisAlignment.start,
                                                mainAxisSize: MainAxisSize.min,
                                                children: [
                                                  Text(u.name, style: AppText.label),
                                                  const SizedBox(height: 2),
                                                  Text(
                                                    PosFormatters.rupiah(u.sellPrice),
                                                    style: AppText.priceTag,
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
        // Thumb Zone Bar: tombol utama Scan Cek Harga & Tambah Barang tepat di jangkauan ibu jari
        ThumbZoneBar(
          child: Row(
            children: [
              Expanded(
                flex: 3,
                child: FilledButton.icon(
                  key: const Key('catalog-scan-shortcut'),
                  onPressed: () {
                    PosHaptics.tap();
                    (widget.onOpenPriceScanner ?? widget.onOpenCashierScanner)?.call();
                  },
                  icon: const Icon(Icons.qr_code_scanner, size: 20),
                  label: const Text('Scan Cek Harga'),
                ),
              ),
              if (isOwner && widget.onOpenQuickAddProduct != null) ...[
                const SizedBox(width: AppSpacing.xs),
                Expanded(
                  flex: 2,
                  child: OutlinedButton.icon(
                    key: const Key('owner-quick-add-shortcut'),
                    onPressed: () {
                      PosHaptics.tap();
                      widget.onOpenQuickAddProduct?.call();
                    },
                    icon: const Icon(Icons.add_box_outlined, size: 18),
                    label: const Text('Barang Baru'),
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}
