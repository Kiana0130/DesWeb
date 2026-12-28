import 'package:sqflite/sqflite.dart';

import '../../../core/database/pos_database.dart';
import '../../../core/network/pos_api_client.dart';
import '../../../core/utils/decimal_qty.dart';
import '../domain/cart_models.dart';

/// Persistensi draft keranjang di SQLite (`draft_cart_items`) serta validasi server
/// (`POST /api/v1/pos/cart/validate`).
///
/// TIDAK PERNAH menyimpan `approvalToken` ke SQLite!
class CartRepository {
  CartRepository({
    required this._database,
    required this._apiClient,
  });

  final PosDatabase _database;
  final PosApiClient _apiClient;

  Future<List<DraftCartItem>> loadDraftItems() async {
    final db = await _database.database;
    final rows = await db.query('draft_cart_items', orderBy: 'updated_at ASC');
    final items = <DraftCartItem>[];
    for (final r in rows) {
      final qtyMilli = (r['qty_milli'] as num?)?.toInt() ?? 0;
      final price = (r['default_unit_price'] as num?)?.toInt() ?? 0;
      if (qtyMilli <= 0 || price <= 0) continue;
      items.add(
        DraftCartItem(
          productUnitId: r['product_unit_id'].toString(),
          productId: r['product_id'].toString(),
          productName: r['product_name'].toString(),
          unitName: r['unit_name'].toString(),
          unitSymbol: r['unit_symbol'].toString(),
          qty: DecimalQty.fromMilli(qtyMilli),
          defaultUnitPrice: price,
          allowFractionalQty: (r['allow_fractional_qty'] as num?)?.toInt() == 1,
          codeScanned: r['code_scanned']?.toString(),
          overridePrice: (r['override_price'] as num?)?.toInt(),
          overrideReason: r['override_reason']?.toString(),
        ),
      );
    }
    return items;
  }

  Future<void> upsertDraftItem(DraftCartItem item) async {
    final db = await _database.database;
    await db.insert(
      'draft_cart_items',
      {
        'product_unit_id': item.productUnitId,
        'product_id': item.productId,
        'product_name': item.productName,
        'unit_name': item.unitName,
        'unit_symbol': item.unitSymbol,
        'qty_milli': item.qty.milliUnits,
        'default_unit_price': item.defaultUnitPrice,
        'allow_fractional_qty': item.allowFractionalQty ? 1 : 0,
        'code_scanned': item.codeScanned,
        'override_price': item.overridePrice,
        'override_reason': item.overrideReason,
        'updated_at': DateTime.now().toUtc().toIso8601String(),
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<void> removeDraftItem(String productUnitId) async {
    final db = await _database.database;
    await db.delete(
      'draft_cart_items',
      where: 'product_unit_id = ?',
      whereArgs: [productUnitId],
    );
  }

  Future<void> clearDraft() async {
    final db = await _database.database;
    await db.delete('draft_cart_items');
  }

  Future<ServerCartValidationResult> validateCartOnServer(List<DraftCartItem> items) async {
    final res = await _apiClient.post(
      '/pos/cart/validate',
      body: {
        'items': items.map((e) => e.toApiItemDto(includeExpectedPrice: true)).toList(),
      },
      includeAuth: true,
      includeDeviceId: true,
    );
    return ServerCartValidationResult.fromJson(res.data as Map<String, dynamic>);
  }
}
