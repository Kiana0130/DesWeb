import '../../../core/database/pos_database.dart';
import '../../../core/errors/api_exception.dart';
import '../../../core/network/pos_api_client.dart';
import '../../../core/utils/decimal_qty.dart';
import '../domain/catalog_models.dart';

/// Menyediakan pencarian produk dari cache SQLite lokal dan lookup barcode/QR
/// (online-first melalui `GET /api/v1/pos/lookup/code/:code`, fallback ke cache lokal saat offline).
class CatalogRepository {
  CatalogRepository({
    required this._database,
    required this._apiClient,
  });

  final PosDatabase _database;
  final PosApiClient _apiClient;

  Future<List<CachedCategory>> listActiveCategories() async {
    final db = await _database.database;
    final rows = await db.query(
      'categories_cache',
      where: 'is_active = 1',
      orderBy: 'sort_order ASC, name ASC',
    );
    return rows.map(CachedCategory.fromDb).toList();
  }

  /// Ambil satu produk beserta seluruh satuan jual aktifnya dari cache lokal
  /// (dipakai untuk menampilkan seluruh harga eceran + renteng/dus saat Cek Harga).
  Future<ProductWithUnits?> getProductById(String productId) async {
    final db = await _database.database;
    final productRows = await db.rawQuery('''
      SELECT p.*, c.name AS category_name
      FROM products_cache p
      LEFT JOIN categories_cache c ON c.id = p.category_id
      WHERE p.id = ?
      LIMIT 1
    ''', [productId]);
    if (productRows.isEmpty) return null;

    final r = productRows.first;
    final unitRows = await db.rawQuery('''
      SELECT u.*, sp.cached_available_qty
      FROM product_units_cache u
      INNER JOIN stock_pools_cache sp ON sp.id = u.stock_pool_id
      WHERE u.product_id = ?
        AND u.is_active = 1
        AND sp.is_active = 1
      ORDER BY u.sell_price ASC, u.name ASC
    ''', [productId]);

    final units = unitRows
        .map(
          (row) => CachedProductUnit(
            id: row['id'].toString(),
            productId: productId,
            stockPoolId: row['stock_pool_id'].toString(),
            name: row['name'].toString(),
            unitSymbol: row['unit_symbol'].toString(),
            deductionQty: DecimalQty.parseOrZero(row['deduction_qty']?.toString()),
            sellPrice: (row['sell_price'] as num?)?.toInt() ?? 0,
            originalPrice: (row['original_price'] as num?)?.toInt(),
            allowFractionalQty: (row['allow_fractional_qty'] as num?)?.toInt() == 1,
            isActive: true,
            cachedAvailableBaseQty: DecimalQty.parseOrZero(row['cached_available_qty']?.toString()),
            updatedAt: row['updated_at'].toString(),
          ),
        )
        .toList();

    return ProductWithUnits(
      id: productId,
      sku: r['sku']?.toString(),
      name: r['name'].toString(),
      slug: r['slug'].toString(),
      categoryId: r['category_id'].toString(),
      categoryName: r['category_name']?.toString(),
      description: r['description']?.toString(),
      imageUrl: r['image_url']?.toString(),
      stockMode: r['stock_mode']?.toString() ?? 'SHARED',
      isActive: (r['is_active'] as num?)?.toInt() == 1,
      units: units,
      updatedAt: r['updated_at'].toString(),
    );
  }

  /// Cari produk aktif (berdasarkan nama, SKU, atau kode barcode/QR) dan sertakan
  /// seluruh `product_units` aktif yang terikat pada stock pool aktif.
  Future<List<ProductWithUnits>> searchProducts({
    String query = '',
    String? categoryId,
    int limit = 100,
  }) async {
    final db = await _database.database;
    final trimmed = query.trim();

    final whereParts = <String>['p.is_active = 1', 'c.is_active = 1'];
    final args = <Object?>[];

    if (categoryId != null && categoryId.isNotEmpty) {
      whereParts.add('p.category_id = ?');
      args.add(categoryId);
    }

    if (trimmed.isNotEmpty) {
      final like = '%$trimmed%';
      whereParts.add('''(
        LOWER(p.name) LIKE LOWER(?)
        OR LOWER(COALESCE(p.sku, '')) LIKE LOWER(?)
        OR EXISTS (
          SELECT 1 FROM product_units_cache u
          INNER JOIN product_codes_cache pc ON pc.product_unit_id = u.id
          WHERE u.product_id = p.id AND u.is_active = 1 AND pc.is_active = 1
            AND LOWER(pc.code) LIKE LOWER(?)
        )
      )''');
      args.addAll([like, like, like]);
    }

    args.add(limit);

    final productRows = await db.rawQuery('''
      SELECT p.*, c.name AS category_name
      FROM products_cache p
      INNER JOIN categories_cache c ON c.id = p.category_id
      WHERE ${whereParts.join(' AND ')}
      ORDER BY p.name ASC
      LIMIT ?
    ''', args);

    if (productRows.isEmpty) return const [];

    final productIds = productRows.map((r) => r['id'].toString()).toList();
    final placeholders = List.filled(productIds.length, '?').join(',');

    final unitRows = await db.rawQuery('''
      SELECT u.*, sp.cached_available_qty
      FROM product_units_cache u
      INNER JOIN stock_pools_cache sp ON sp.id = u.stock_pool_id
      WHERE u.product_id IN ($placeholders)
        AND u.is_active = 1
        AND sp.is_active = 1
      ORDER BY u.sell_price ASC, u.name ASC
    ''', productIds);

    final unitsByProduct = <String, List<CachedProductUnit>>{};
    for (final row in unitRows) {
      final pid = row['product_id'].toString();
      unitsByProduct.putIfAbsent(pid, () => []).add(
            CachedProductUnit(
              id: row['id'].toString(),
              productId: pid,
              stockPoolId: row['stock_pool_id'].toString(),
              name: row['name'].toString(),
              unitSymbol: row['unit_symbol'].toString(),
              deductionQty: DecimalQty.parseOrZero(row['deduction_qty']?.toString()),
              sellPrice: (row['sell_price'] as num?)?.toInt() ?? 0,
              originalPrice: (row['original_price'] as num?)?.toInt(),
              allowFractionalQty: (row['allow_fractional_qty'] as num?)?.toInt() == 1,
              isActive: true,
              cachedAvailableBaseQty: DecimalQty.parseOrZero(row['cached_available_qty']?.toString()),
              updatedAt: row['updated_at'].toString(),
            ),
          );
    }

    return productRows
        .map((r) {
          final id = r['id'].toString();
          return ProductWithUnits(
            id: id,
            sku: r['sku']?.toString(),
            name: r['name'].toString(),
            slug: r['slug'].toString(),
            categoryId: r['category_id'].toString(),
            categoryName: r['category_name']?.toString(),
            description: r['description']?.toString(),
            imageUrl: r['image_url']?.toString(),
            stockMode: r['stock_mode']?.toString() ?? 'SHARED',
            isActive: true,
            units: unitsByProduct[id] ?? const [],
            updatedAt: r['updated_at'].toString(),
          );
        })
        .where((p) => p.units.isNotEmpty)
        .toList();
  }

  /// Lookup barcode pabrik / QR internal -> tepat 1 `product_unit`.
  /// - Saat online: memanggil `GET /api/v1/pos/lookup/code/:code`.
  /// - Saat offline (atau gagal jaringan): mencari pada cache SQLite lokal dan
  ///   menandai `fromCache = true` agar kasir tahu hasil perlu divalidasi saat online.
  Future<CodeLookupResult?> lookupByCode(
    String rawCode, {
    required bool isOnline,
  }) async {
    final code = rawCode.trim();
    if (code.isEmpty) return null;

    if (isOnline) {
      try {
        final encoded = Uri.encodeComponent(code);
        final res = await _apiClient.get(
          '/pos/lookup/code/$encoded',
          includeAuth: true,
          includeDeviceId: true,
        );
        if (res.data is Map<String, dynamic>) {
          return CodeLookupResult.fromOnlineJson(res.data as Map<String, dynamic>);
        }
        return null;
      } on ApiException catch (e) {
        if (e.statusCode == 404) return null;
        if (!e.isNetworkError && !e.isTimeout) rethrow;
        // Jatuh ke cache lokal jika koneksi putus di tengah jalan
      }
    }

    return lookupInLocalCache(code);
  }

  Future<CodeLookupResult?> lookupInLocalCache(String rawCode) async {
    final code = rawCode.trim();
    if (code.isEmpty) return null;

    final db = await _database.database;
    final rows = await db.rawQuery('''
      SELECT
        pc.code,
        pc.code_type,
        u.id AS product_unit_id,
        u.product_id,
        p.name AS product_name,
        p.sku AS product_sku,
        u.name AS unit_name,
        u.unit_symbol,
        u.deduction_qty,
        u.sell_price,
        u.original_price,
        u.allow_fractional_qty,
        sp.cached_available_qty
      FROM product_codes_cache pc
      INNER JOIN product_units_cache u ON u.id = pc.product_unit_id
      INNER JOIN products_cache p ON p.id = u.product_id
      INNER JOIN stock_pools_cache sp ON sp.id = u.stock_pool_id
      WHERE pc.code = ?
        AND pc.is_active = 1
        AND u.is_active = 1
        AND p.is_active = 1
        AND sp.is_active = 1
      LIMIT 1
    ''', [code]);

    if (rows.isEmpty) return null;
    final r = rows.first;
    final avail = DecimalQty.parseOrZero(r['cached_available_qty']?.toString());
    final deduct = DecimalQty.parseOrZero(r['deduction_qty']?.toString());

    return CodeLookupResult(
      code: r['code'].toString(),
      codeType: r['code_type'].toString(),
      productUnitId: r['product_unit_id'].toString(),
      productId: r['product_id'].toString(),
      productName: r['product_name'].toString(),
      productSku: r['product_sku']?.toString(),
      unitName: r['unit_name'].toString(),
      unitSymbol: r['unit_symbol'].toString(),
      deductionQty: deduct,
      sellPrice: (r['sell_price'] as num?)?.toInt() ?? 0,
      originalPrice: (r['original_price'] as num?)?.toInt(),
      allowFractionalQty: (r['allow_fractional_qty'] as num?)?.toInt() == 1,
      availableBaseQty: avail,
      inStock: avail.milliUnits >= deduct.milliUnits,
      fromCache: true,
    );
  }
}
