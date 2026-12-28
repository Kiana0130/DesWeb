import 'dart:convert';
import 'package:sqflite/sqflite.dart';

import '../../../core/database/pos_database.dart';
import '../../../core/errors/api_exception.dart';
import '../../../core/network/pos_api_client.dart';
import '../../../core/utils/idempotency.dart';
import '../domain/checkout_models.dart';

/// Mengelola checkout final POS (`POST /api/v1/pos/sales`) beserta persistensi
/// operasi pending di SQLite (`pending_checkouts`) agar:
/// - Satu checkout bisnis menggunakan tepat satu `Idempotency-Key` UUID v4.
/// - Retry akibat timeout/koneksi putus/restart aplikasi memakai key & payload IDENTIK.
/// - Aplikasi tidak mengirim checkout kedua selama hasil checkout pending belum diketahui.
class CheckoutRepository {
  CheckoutRepository({
    required this._database,
    required this._apiClient,
  });

  final PosDatabase _database;
  final PosApiClient _apiClient;

  Future<PendingCheckoutRecord?> getActivePendingCheckout() async {
    final db = await _database.database;
    final rows = await db.query(
      'pending_checkouts',
      orderBy: 'created_at DESC',
      limit: 1,
    );
    if (rows.isEmpty) return null;
    return PendingCheckoutRecord.fromDb(rows.first);
  }

  /// Menyimpan metadata pending checkout SEBELUM mengirim HTTP request agar bertahan
  /// bila aplikasi tertutup paksa / koneksi putus di tengah jalan.
  Future<PendingCheckoutRecord> createOrReusePendingCheckout({
    required Map<String, dynamic> payload,
    required int totalAmount,
  }) async {
    final fingerprint = IdempotencyHelper.canonicalJson(payload);
    final existing = await getActivePendingCheckout();

    if (existing != null) {
      if (existing.payloadFingerprint == fingerprint) {
        return existing;
      }
      throw const ApiException(
        statusCode: 409,
        code: 'PENDING_CHECKOUT_EXISTS',
        message:
            'Masih ada transaksi checkout sebelumnya yang belum mendapat kepastian server. Selesaikan atau batalkan pemulihan transaksi pending terlebih dahulu.',
      );
    }

    final key = IdempotencyHelper.generateUuidV4();
    final now = DateTime.now().toUtc().toIso8601String();
    final record = PendingCheckoutRecord(
      idempotencyKey: key,
      payloadJson: jsonEncode(payload),
      payloadFingerprint: fingerprint,
      totalAmount: totalAmount,
      status: 'PENDING',
      createdAt: now,
      lastAttemptAt: now,
    );

    final db = await _database.database;
    await db.insert(
      'pending_checkouts',
      {
        'idempotency_key': record.idempotencyKey,
        'payload_json': record.payloadJson,
        'payload_fingerprint': record.payloadFingerprint,
        'total_amount': record.totalAmount,
        'status': record.status,
        'created_at': record.createdAt,
        'last_attempt_at': record.lastAttemptAt,
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
    return record;
  }

  Future<CompletedSaleResult> executePendingCheckout(PendingCheckoutRecord pending) async {
    final db = await _database.database;
    await db.update(
      'pending_checkouts',
      {
        'last_attempt_at': DateTime.now().toUtc().toIso8601String(),
        'last_error': null,
      },
      where: 'idempotency_key = ?',
      whereArgs: [pending.idempotencyKey],
    );

    try {
      final res = await _apiClient.post(
        '/pos/sales',
        body: pending.payloadJson,
        idempotencyKey: pending.idempotencyKey,
        includeAuth: true,
        includeDeviceId: true,
      );

      await clearPendingCheckout(pending.idempotencyKey);
      return CompletedSaleResult.fromApiResponse(
        res.data as Map<String, dynamic>,
        idempotentReplayed: res.idempotentReplayed,
      );
    } on ApiException catch (e) {
      if (e.isNetworkError || e.isTimeout || e.isIdempotencyInProgress) {
        // Hasil belum pasti -> PERTAHANKAN pending record & key yang sama untuk retry!
        await db.update(
          'pending_checkouts',
          {'last_error': e.userMessage},
          where: 'idempotency_key = ?',
          whereArgs: [pending.idempotencyKey],
        );
      } else {
        // Penolakan bisnis definitif dari server (400/403/409 stok/422) ->
        // transaksi pasti tidak terbentuk di server, aman bersihkan pending record.
        await clearPendingCheckout(pending.idempotencyKey);
      }
      rethrow;
    }
  }

  Future<void> clearPendingCheckout(String idempotencyKey) async {
    final db = await _database.database;
    await db.delete(
      'pending_checkouts',
      where: 'idempotency_key = ?',
      whereArgs: [idempotencyKey],
    );
  }
}
