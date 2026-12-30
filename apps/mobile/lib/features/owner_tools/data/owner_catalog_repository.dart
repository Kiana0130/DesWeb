import '../../../core/network/pos_api_client.dart';
import '../../../core/utils/decimal_qty.dart';
import '../../../core/utils/idempotency.dart';

class OwnerCategoryOption {
  const OwnerCategoryOption({required this.id, required this.name, required this.slug});

  final String id;
  final String name;
  final String slug;
}

class OwnerTodaySummary {
  const OwnerTodaySummary({
    required this.transactionCount,
    required this.netSalesAfterCorrections,
    required this.lowStockCount,
  });

  final int transactionCount;
  final int netSalesAfterCorrections;
  final int lowStockCount;
}

class QuickCreateProductResult {
  const QuickCreateProductResult({
    required this.productId,
    required this.name,
    required this.notices,
  });

  final String productId;
  final String name;
  final List<String> notices;
}

/// Repository operasi manajemen toko khusus `OWNER` dari aplikasi Android (`POS_ACTIVE`).
/// Seluruh endpoint tetap dilindungi RBAC server-side (`@Roles('OWNER')`).
class OwnerCatalogRepository {
  OwnerCatalogRepository({required this.apiClient});

  final PosApiClient apiClient;

  static DecimalQty _qtyFromDouble(double value) =>
      DecimalQty.parseOrZero(value.clamp(0, 999999999).toStringAsFixed(3));

  static const List<Map<String, Object>> standardGroceryCategories = [
    {'name': 'Beras, Gula, Minyak & Tepung', 'slug': 'beras-gula-minyak-tepung', 'sortOrder': 1},
    {'name': 'Telur', 'slug': 'telur', 'sortOrder': 2},
    {'name': 'Mie Instan & Pop Mie', 'slug': 'mie-instan-pop-mie', 'sortOrder': 3},
    {'name': 'Minuman & Es Krim', 'slug': 'minuman-es-krim', 'sortOrder': 4},
    {'name': 'Kopi & Minuman Sachet', 'slug': 'kopi-minuman-sachet', 'sortOrder': 5},
    {'name': 'Biskuit, Wafer & Kue', 'slug': 'biskuit-wafer-kue', 'sortOrder': 6},
    {'name': 'Jajanan, Permen & Roti', 'slug': 'jajanan-permen-roti', 'sortOrder': 7},
    {'name': 'Bumbu, Saus & Bahan Kue', 'slug': 'bumbu-saus-bahan-kue', 'sortOrder': 8},
    {'name': 'Plastik, Thinwall & Kemasan', 'slug': 'plastik-thinwall-kemasan', 'sortOrder': 9},
    {'name': 'Popok & Pembalut', 'slug': 'popok-pembalut', 'sortOrder': 10},
    {'name': 'Sabun, Kebersihan & Obat Nyamuk', 'slug': 'sabun-kebersihan-obat-nyamuk', 'sortOrder': 11},
    {'name': 'Rokok & Serba-serbi', 'slug': 'rokok-serba-serbi', 'sortOrder': 12},
  ];

  static String sanitizeSlug(String raw) {
    final cleaned = raw
        .trim()
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9\s-]'), '')
        .replaceAll(RegExp(r'\s+'), '-')
        .replaceAll(RegExp(r'-+'), '-')
        .replaceAll(RegExp(r'^-|-$'), '');
    return cleaned.isEmpty ? 'produk-${DateTime.now().millisecondsSinceEpoch}' : cleaned;
  }

  Future<List<OwnerCategoryOption>> listCategories() async {
    final res = await apiClient.get('/categories');
    final list = res.data is List ? res.data as List : const [];
    return list
        .whereType<Map<String, dynamic>>()
        .where((c) => c['isActive'] != false)
        .map(
          (c) => OwnerCategoryOption(
            id: c['id'].toString(),
            name: c['name'].toString(),
            slug: c['slug']?.toString() ?? '',
          ),
        )
        .toList();
  }

  Future<OwnerCategoryOption> createCategory(String name, {int sortOrder = 10}) async {
    final res = await apiClient.post(
      '/categories',
      body: {
        'name': name.trim(),
        'slug': sanitizeSlug(name),
        'sortOrder': sortOrder,
      },
    );
    final data = res.data as Map<String, dynamic>;
    return OwnerCategoryOption(
      id: data['id'].toString(),
      name: data['name'].toString(),
      slug: data['slug']?.toString() ?? '',
    );
  }

  Future<int> seedStandardCategories() async {
    var created = 0;
    for (final cat in standardGroceryCategories) {
      try {
        await apiClient.post('/categories', body: cat);
        created++;
      } catch (_) {
        // Lewati jika sudah ada
      }
    }
    return created;
  }

  Future<QuickCreateProductResult> createProductComplete({
    required String name,
    required String categoryId,
    required String baseUnitName,
    required String baseUnitSymbol,
    required int baseSellPrice,
    String? baseBarcode,
    bool isWebVisible = true,
    bool isEggTrayPreset = false,
    int? eggHalfTrayPrice,
    int? eggFullTrayPrice,
    bool includeWholesale = false,
    String? wholesaleName,
    String? wholesaleSymbol,
    int? wholesaleQtyInside,
    int? wholesaleSellPrice,
    String? wholesaleBarcode,
    double openingQty = 0,
    double openingUnitCost = 0,
    double minStockQty = 5,
    double targetStockQty = 20,
    String? photoFilePath,
  }) async {
    final units = <Map<String, dynamic>>[
      {
        'stockPoolIndex': 0,
        'name': baseUnitName.trim(),
        'unitSymbol': baseUnitSymbol.trim(),
        'deductionQty': '1.000',
        'sellPrice': baseSellPrice,
        'originalPrice': null,
        'allowFractionalQty': false,
        'isDefaultWebUnit': true,
        'isWebVisible': isWebVisible,
        if (baseBarcode != null && baseBarcode.trim().isNotEmpty)
          'codes': [
            {'codeType': 'FACTORY_BARCODE', 'code': baseBarcode.trim()},
          ],
      },
    ];

    if (isEggTrayPreset) {
      if (eggHalfTrayPrice != null && eggHalfTrayPrice > 0) {
        units.add({
          'stockPoolIndex': 0,
          'name': '1/2 Rak (15 butir)',
          'unitSymbol': '1/2rak',
          'deductionQty': '15.000',
          'sellPrice': eggHalfTrayPrice,
          'originalPrice': null,
          'allowFractionalQty': false,
          'isDefaultWebUnit': false,
          'isWebVisible': isWebVisible,
        });
      }
      if (eggFullTrayPrice != null && eggFullTrayPrice > 0) {
        units.add({
          'stockPoolIndex': 0,
          'name': '1 Rak (30 butir)',
          'unitSymbol': 'rak',
          'deductionQty': '30.000',
          'sellPrice': eggFullTrayPrice,
          'originalPrice': null,
          'allowFractionalQty': false,
          'isDefaultWebUnit': false,
          'isWebVisible': isWebVisible,
        });
      }
    } else if (includeWholesale &&
        wholesaleName != null &&
        wholesaleQtyInside != null &&
        wholesaleQtyInside > 1 &&
        wholesaleSellPrice != null &&
        wholesaleSellPrice > 0) {
      final wSymbol = (wholesaleSymbol != null && wholesaleSymbol.trim().isNotEmpty)
          ? wholesaleSymbol.trim()
          : wholesaleName.trim().toLowerCase().substring(0, wholesaleName.trim().length.clamp(1, 8));
      units.add({
        'stockPoolIndex': 0,
        'name': '${wholesaleName.trim()} (isi $wholesaleQtyInside)',
        'unitSymbol': wSymbol,
        'deductionQty': _qtyFromDouble(wholesaleQtyInside.toDouble()).toApiString(),
        'sellPrice': wholesaleSellPrice,
        'originalPrice': null,
        'allowFractionalQty': false,
        'isDefaultWebUnit': false,
        'isWebVisible': isWebVisible,
        if (wholesaleBarcode != null && wholesaleBarcode.trim().isNotEmpty)
          'codes': [
            {'codeType': 'FACTORY_BARCODE', 'code': wholesaleBarcode.trim()},
          ],
      });
    }

    final res = await apiClient.post(
      '/products',
      body: {
        'sku': null,
        'name': name.trim(),
        'slug': sanitizeSlug(name),
        'categoryId': categoryId,
        'description': null,
        'stockMode': 'SHARED',
        'isFeatured': false,
        'isActive': true,
        'stockPools': [
          {
            'name': 'Stok Utama',
            'baseUnit': baseUnitSymbol.trim(),
            'minStockQty': _qtyFromDouble(minStockQty).toApiString(),
            'targetStockQty': _qtyFromDouble(targetStockQty).toApiString(),
          },
        ],
        'units': units,
      },
    );

    final created = res.data as Map<String, dynamic>;
    final productId = created['id'].toString();
    final pools = created['stockPools'] is List ? created['stockPools'] as List : const [];
    final primaryPoolId =
        pools.isNotEmpty && pools.first is Map ? (pools.first as Map)['id']?.toString() : null;
    final notices = <String>[];

    if (primaryPoolId != null && openingQty > 0) {
      try {
        await apiClient.post(
          '/inventory/opening-balance',
          idempotencyKey: IdempotencyHelper.generateUuidV4(),
          body: {
            'stockPoolId': primaryPoolId,
            'qty': _qtyFromDouble(openingQty).toApiString(),
            'unitCost': openingUnitCost.clamp(0, 999999999).toStringAsFixed(4),
            'reason': 'Stok awal saat tambah barang dari HP Owner',
          },
        );
        notices.add('stok awal ${_qtyFromDouble(openingQty).toDisplayString()}');
      } catch (_) {
        notices.add('stok awal gagal dicatat (isi ulang lewat Ubah Stok)');
      }
    }

    if (photoFilePath != null && photoFilePath.trim().isNotEmpty) {
      try {
        await apiClient.postMultipartFile(
          '/products/$productId/image',
          fieldName: 'file',
          filePath: photoFilePath,
        );
        notices.add('foto terunggah');
      } catch (_) {
        notices.add('foto gagal diunggah');
      }
    }

    return QuickCreateProductResult(
      productId: productId,
      name: name.trim(),
      notices: notices,
    );
  }

  Future<void> updateUnitSellPrice({
    required String unitId,
    required int sellPrice,
    String? reason,
  }) async {
    await apiClient.patch(
      '/product-units/$unitId',
      body: {
        'sellPrice': sellPrice,
        'reason': (reason != null && reason.trim().isNotEmpty)
            ? reason.trim()
            : 'Update harga cepat oleh Owner dari HP',
      },
    );
  }

  Future<void> updateProductBasics({
    required String productId,
    String? name,
    String? categoryId,
    bool? isActive,
  }) async {
    await apiClient.patch(
      '/products/$productId',
      body: {
        if (name != null && name.trim().isNotEmpty) 'name': name.trim(),
        if (categoryId != null && categoryId.trim().isNotEmpty) 'categoryId': categoryId.trim(),
        'isActive': ?isActive,
      },
    );
  }

  Future<void> setUnitWebVisibility({
    required String unitId,
    required bool isWebVisible,
  }) async {
    await apiClient.patch(
      '/product-units/$unitId',
      body: {'isWebVisible': isWebVisible},
    );
  }

  Future<void> hardDeleteProduct(String productId) async {
    await apiClient.delete('/products/$productId');
  }

  Future<void> addIncomingStock({
    required String stockPoolId,
    required double qty,
    double? unitCost,
    String? reason,
  }) async {
    await apiClient.post(
      '/inventory/adjustments',
      idempotencyKey: IdempotencyHelper.generateUuidV4(),
      body: {
        'stockPoolId': stockPoolId,
        'direction': 'IN',
        'qty': _qtyFromDouble(qty).toApiString(),
        if (unitCost != null && unitCost >= 0) 'unitCost': unitCost.toStringAsFixed(4),
        'reason': (reason != null && reason.trim().isNotEmpty)
            ? reason.trim()
            : 'Tambah stok barang masuk dari HP Owner',
      },
    );
  }

  /// Koreksi stok tepat (stok opname / salah input) melalui immutable stock ledger:
  /// otomatis mengirim ADJUSTMENT_IN atau ADJUSTMENT_OUT sebesar selisihnya.
  Future<void> adjustStockExact({
    required String stockPoolId,
    required double currentQty,
    required double targetQty,
    String? reason,
  }) async {
    final diff = ((targetQty - currentQty) * 1000).round() / 1000.0;
    if (diff == 0) return;
    final direction = diff > 0 ? 'IN' : 'OUT';
    final absQty = diff.abs();
    await apiClient.post(
      '/inventory/adjustments',
      idempotencyKey: IdempotencyHelper.generateUuidV4(),
      body: {
        'stockPoolId': stockPoolId,
        'direction': direction,
        'qty': _qtyFromDouble(absQty).toApiString(),
        'reason': (reason != null && reason.trim().isNotEmpty)
            ? reason.trim()
            : 'Koreksi stok (salah input / stok opname) dari HP Owner',
      },
    );
  }

  Future<OwnerTodaySummary> getTodaySummary() async {
    final salesRes = await apiClient.get(
      '/reports/sales-summary',
      query: const {'period': 'daily'},
    );
    final lowRes = await apiClient.get('/inventory/low-stock');

    final salesData = salesRes.data is Map<String, dynamic>
        ? salesRes.data as Map<String, dynamic>
        : const <String, dynamic>{};
    final totals = salesData['totals'] is Map<String, dynamic>
        ? salesData['totals'] as Map<String, dynamic>
        : salesData;
    final lowList = lowRes.data is List ? lowRes.data as List : const [];

    return OwnerTodaySummary(
      transactionCount: (totals['transactionCount'] as num?)?.toInt() ?? 0,
      netSalesAfterCorrections:
          (totals['netSalesAfterCorrections'] as num?)?.toInt() ??
          (totals['netSales'] as num?)?.toInt() ??
          0,
      lowStockCount: lowList.length,
    );
  }
}
