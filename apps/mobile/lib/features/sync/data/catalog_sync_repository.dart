import 'package:sqflite/sqflite.dart';

import '../../../core/database/pos_database.dart';
import '../../../core/network/pos_api_client.dart';

class CatalogSyncResult {
  const CatalogSyncResult({
    required this.serverTime,
    required this.isDelta,
    required this.categoriesCount,
    required this.productsCount,
    required this.unitsCount,
    required this.codesCount,
    required this.maxCashierDiscountPct,
  });

  final String serverTime;
  final bool isDelta;
  final int categoriesCount;
  final int productsCount;
  final int unitsCount;
  final int codesCount;
  final String maxCashierDiscountPct;
}

/// Mengelola sinkronisasi penuh & delta katalog (`GET /api/v1/pos/sync/catalog`)
/// ke cache SQLite lokal secara atomik.
///
/// Aturan konsistensi:
/// - Seluruh upsert batch berlangsung dalam SATU transaksi SQLite.
/// - Cursor `last_sync_cursor` (`serverTime`) HANYA disimpan setelah seluruh batch sukses.
/// - Pada full sync, baris cache lama yang tidak lagi dikirim server dihapus bersih.
/// - Pada delta sync, produk/satuan/pool yang dinonaktifkan (`isActive = false`) diperbarui
///   statusnya sehingga tidak dapat dipilih lagi di mode offline.
class CatalogSyncRepository {
  CatalogSyncRepository({
    required this._apiClient,
    required this._database,
  });

  static const String _cursorKey = 'last_sync_cursor';
  static const String _policyMaxDiscountKey = 'max_cashier_discount_pct';

  final PosApiClient _apiClient;
  final PosDatabase _database;

  Future<String?> getLastSyncCursor() async {
    final db = await _database.database;
    final rows = await db.query(
      'sync_metadata',
      where: 'key = ?',
      whereArgs: [_cursorKey],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    return rows.first['value']?.toString();
  }

  Future<String> getCachedMaxCashierDiscountPct() async {
    final db = await _database.database;
    final rows = await db.query(
      'sync_metadata',
      where: 'key = ?',
      whereArgs: [_policyMaxDiscountKey],
      limit: 1,
    );
    if (rows.isEmpty) return '5.00';
    return rows.first['value']?.toString() ?? '5.00';
  }

  Future<CatalogSyncResult> syncCatalog({bool forceFull = false}) async {
    final existingCursor = forceFull ? null : await getLastSyncCursor();

    final res = await _apiClient.get(
      '/pos/sync/catalog',
      query: existingCursor != null ? {'updatedSince': existingCursor} : null,
      includeAuth: true,
      includeDeviceId: true,
    );

    final payload = res.data as Map<String, dynamic>;
    final serverTime = payload['serverTime']?.toString() ?? DateTime.now().toUtc().toIso8601String();
    final isDelta = payload['isDelta'] == true && !forceFull && existingCursor != null;
    final policy = payload['policy'] as Map<String, dynamic>? ?? const {};
    final maxDiscountPct = policy['maxCashierDiscountPct']?.toString() ?? '5.00';

    final categories = (payload['categories'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();
    final products = (payload['products'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();
    final stockPools = (payload['stockPools'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();
    final productUnits = (payload['productUnits'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();
    final productCodes = (payload['productCodes'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();

    final db = await _database.database;
    await db.transaction((txn) async {
      if (!isDelta) {
        // Full snapshot mengganti cache secara bersih agar item/kode nonaktif tidak tertinggal
        await txn.delete('product_codes_cache');
        await txn.delete('product_units_cache');
        await txn.delete('stock_pools_cache');
        await txn.delete('products_cache');
        await txn.delete('categories_cache');
      }

      for (final c in categories) {
        await txn.insert(
          'categories_cache',
          {
            'id': c['id'].toString(),
            'name': c['name']?.toString() ?? '',
            'slug': c['slug']?.toString() ?? '',
            'icon': c['icon']?.toString(),
            'sort_order': (c['sortOrder'] as num?)?.toInt() ?? 0,
            'is_active': c['isActive'] == false ? 0 : 1,
            'updated_at': c['updatedAt']?.toString() ?? serverTime,
          },
          conflictAlgorithm: ConflictAlgorithm.replace,
        );
      }

      for (final p in products) {
        await txn.insert(
          'products_cache',
          {
            'id': p['id'].toString(),
            'sku': p['sku']?.toString(),
            'name': p['name']?.toString() ?? '',
            'slug': p['slug']?.toString() ?? '',
            'category_id': p['categoryId']?.toString() ?? '',
            'description': p['description']?.toString(),
            'image_url': p['imageUrl']?.toString(),
            'stock_mode': p['stockMode']?.toString() ?? 'SHARED',
            'is_active': p['isActive'] == false ? 0 : 1,
            'updated_at': p['updatedAt']?.toString() ?? serverTime,
          },
          conflictAlgorithm: ConflictAlgorithm.replace,
        );
      }

      for (final pool in stockPools) {
        await txn.insert(
          'stock_pools_cache',
          {
            'id': pool['id'].toString(),
            'product_id': pool['productId']?.toString() ?? '',
            'name': pool['name']?.toString() ?? '',
            'base_unit': pool['baseUnit']?.toString() ?? 'pcs',
            'cached_available_qty': pool['availableQty']?.toString() ?? '0.000',
            'is_active': pool['isActive'] == false ? 0 : 1,
            'updated_at': pool['updatedAt']?.toString() ?? serverTime,
          },
          conflictAlgorithm: ConflictAlgorithm.replace,
        );
      }

      for (final u in productUnits) {
        await txn.insert(
          'product_units_cache',
          {
            'id': u['id'].toString(),
            'product_id': u['productId']?.toString() ?? '',
            'stock_pool_id': u['stockPoolId']?.toString() ?? '',
            'name': u['name']?.toString() ?? '',
            'unit_symbol': u['unitSymbol']?.toString() ?? '',
            'deduction_qty': u['deductionQty']?.toString() ?? '1.000',
            'sell_price': (u['sellPrice'] as num?)?.toInt() ?? 0,
            'original_price': (u['originalPrice'] as num?)?.toInt(),
            'allow_fractional_qty': u['allowFractionalQty'] == true ? 1 : 0,
            'is_active': u['isActive'] == false ? 0 : 1,
            'updated_at': u['updatedAt']?.toString() ?? serverTime,
          },
          conflictAlgorithm: ConflictAlgorithm.replace,
        );
      }

      for (final code in productCodes) {
        await txn.insert(
          'product_codes_cache',
          {
            'id': code['id'].toString(),
            'product_unit_id': code['productUnitId']?.toString() ?? '',
            'code': code['code']?.toString() ?? '',
            'code_type': code['codeType']?.toString() ?? 'FACTORY_BARCODE',
            'is_active': code['isActive'] == false ? 0 : 1,
            'updated_at': code['updatedAt']?.toString() ?? serverTime,
          },
          conflictAlgorithm: ConflictAlgorithm.replace,
        );
      }

      // Simpan cursor dan policy HANYA di akhir transaksi atomik
      await txn.insert(
        'sync_metadata',
        {'key': _cursorKey, 'value': serverTime},
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
      await txn.insert(
        'sync_metadata',
        {'key': _policyMaxDiscountKey, 'value': maxDiscountPct},
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
    });

    return CatalogSyncResult(
      serverTime: serverTime,
      isDelta: isDelta,
      categoriesCount: categories.length,
      productsCount: products.length,
      unitsCount: productUnits.length,
      codesCount: productCodes.length,
      maxCashierDiscountPct: maxDiscountPct,
    );
  }
}
