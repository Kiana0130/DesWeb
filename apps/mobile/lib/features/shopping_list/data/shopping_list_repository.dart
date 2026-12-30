import 'package:sqflite/sqflite.dart';

import '../../../core/database/pos_database.dart';
import '../../../core/network/pos_api_client.dart';
import '../../../core/utils/idempotency.dart';
import '../domain/shopping_note_models.dart';

/// Repository Daftar Belanja Kulakan (Bengalon / Sangatta / Sales) yang:
/// - Sinkron antar seluruh HP keluarga melalui `/api/v1/shopping-notes` saat online.
/// - Tetap dapat dibaca, ditambah, dan dicentang dari SQLite cache saat sinyal hilang di jalan.
/// - Menyinkronkan perubahan tertunda (`pending_sync = 1`) ketika koneksi kembali.
class ShoppingListRepository {
  ShoppingListRepository({
    required this._database,
    required this._apiClient,
  });

  final PosDatabase _database;
  final PosApiClient _apiClient;

  Future<List<ShoppingNoteItem>> listLocal({ShoppingSourceChannel? channel}) async {
    final db = await _database.database;
    final rows = await db.query(
      'shopping_notes_cache',
      where: channel != null ? 'source_channel = ?' : null,
      whereArgs: channel != null ? [channel.apiValue] : null,
      orderBy: 'is_bought ASC, updated_at DESC',
    );
    return rows.map(ShoppingNoteItem.fromDb).toList();
  }

  /// Dorong item lokal yang dibuat/dicentang saat offline, lalu tarik daftar terbaru dari server.
  Future<List<ShoppingNoteItem>> syncAndList({
    required bool isOnline,
    ShoppingSourceChannel? channel,
  }) async {
    if (!isOnline) {
      return listLocal(channel: channel);
    }

    final db = await _database.database;
    // 1. Flush perubahan lokal yang belum tersinkron
    final pendingRows = await db.query(
      'shopping_notes_cache',
      where: 'pending_sync = 1',
    );
    for (final row in pendingRows) {
      final item = ShoppingNoteItem.fromDb(row);
      try {
        if (item.id.startsWith('local-')) {
          final res = await _apiClient.post(
            '/shopping-notes',
            body: {
              if (item.productId != null) 'productId': item.productId,
              'itemName': item.itemName,
              'qtyLabel': item.qtyLabel,
              'sourceChannel': item.sourceChannel.apiValue,
              if (item.supplierOrNote != null && item.supplierOrNote!.isNotEmpty)
                'supplierOrNote': item.supplierOrNote,
            },
          );
          final created = ShoppingNoteItem.fromApi(res.data as Map<String, dynamic>);
          if (item.isBought) {
            await _apiClient.patch('/shopping-notes/${created.id}', body: {'isBought': true});
          }
          await db.delete('shopping_notes_cache', where: 'id = ?', whereArgs: [item.id]);
        } else {
          await _apiClient.patch(
            '/shopping-notes/${item.id}',
            body: {'isBought': item.isBought},
          );
          await db.update(
            'shopping_notes_cache',
            {'pending_sync': 0},
            where: 'id = ?',
            whereArgs: [item.id],
          );
        }
      } catch (_) {
        // Biarkan pending_sync = 1 agar dicoba lagi saat koneksi stabil
      }
    }

    // 2. Tarik daftar terbaru dari server
    try {
      final res = await _apiClient.get('/shopping-notes', query: const {'includeBought': 'true'});
      final rawList = res.data is List ? res.data as List : const [];
      final remoteItems = rawList
          .whereType<Map<String, dynamic>>()
          .map(ShoppingNoteItem.fromApi)
          .toList();

      await db.transaction((txn) async {
        // Hapus hanya item yang sudah tersinkron; pertahankan item lokal yang belum terkirim
        await txn.delete('shopping_notes_cache', where: 'pending_sync = 0');
        for (final item in remoteItems) {
          await txn.insert(
            'shopping_notes_cache',
            item.toDbRow(),
            conflictAlgorithm: ConflictAlgorithm.replace,
          );
        }
      });
    } catch (_) {
      // Fallback ke cache lokal jika server tidak terjangkau
    }

    return listLocal(channel: channel);
  }

  Future<ShoppingNoteItem> addNote({
    String? productId,
    required String itemName,
    required String qtyLabel,
    required ShoppingSourceChannel sourceChannel,
    String? supplierOrNote,
    required String actorName,
    required bool isOnline,
  }) async {
    final db = await _database.database;
    if (isOnline) {
      try {
        final res = await _apiClient.post(
          '/shopping-notes',
          body: {
            if (productId != null && productId.isNotEmpty) 'productId': productId,
            'itemName': itemName.trim(),
            'qtyLabel': qtyLabel.trim(),
            'sourceChannel': sourceChannel.apiValue,
            if (supplierOrNote != null && supplierOrNote.trim().isNotEmpty)
              'supplierOrNote': supplierOrNote.trim(),
          },
        );
        final created = ShoppingNoteItem.fromApi(res.data as Map<String, dynamic>);
        await db.insert(
          'shopping_notes_cache',
          created.toDbRow(),
          conflictAlgorithm: ConflictAlgorithm.replace,
        );
        return created;
      } catch (_) {
        // Jatuh ke antrean offline
      }
    }

    final local = ShoppingNoteItem(
      id: 'local-${IdempotencyHelper.generateUuidV4()}',
      productId: productId,
      itemName: itemName.trim(),
      qtyLabel: qtyLabel.trim(),
      sourceChannel: sourceChannel,
      supplierOrNote: supplierOrNote?.trim(),
      isBought: false,
      createdByName: actorName,
      pendingSync: true,
      updatedAt: DateTime.now().toUtc().toIso8601String(),
    );
    await db.insert(
      'shopping_notes_cache',
      local.toDbRow(),
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
    return local;
  }

  Future<void> toggleBought({
    required ShoppingNoteItem item,
    required bool isOnline,
  }) async {
    final db = await _database.database;
    final nextBought = !item.isBought;
    final nowIso = DateTime.now().toUtc().toIso8601String();

    if (isOnline && !item.id.startsWith('local-')) {
      try {
        final res = await _apiClient.patch(
          '/shopping-notes/${item.id}',
          body: {'isBought': nextBought},
        );
        final updated = ShoppingNoteItem.fromApi(res.data as Map<String, dynamic>);
        await db.insert(
          'shopping_notes_cache',
          updated.toDbRow(),
          conflictAlgorithm: ConflictAlgorithm.replace,
        );
        return;
      } catch (_) {
        // Jatuh ke update lokal offline
      }
    }

    await db.update(
      'shopping_notes_cache',
      {
        'is_bought': nextBought ? 1 : 0,
        'pending_sync': 1,
        'updated_at': nowIso,
      },
      where: 'id = ?',
      whereArgs: [item.id],
    );
  }

  Future<void> updateNote({
    required ShoppingNoteItem item,
    required String itemName,
    required String qtyLabel,
    required ShoppingSourceChannel sourceChannel,
    String? supplierOrNote,
    required bool isOnline,
  }) async {
    final db = await _database.database;
    final nowIso = DateTime.now().toUtc().toIso8601String();
    final cleanNote = (supplierOrNote ?? '').trim();

    if (isOnline && !item.id.startsWith('local-')) {
      try {
        final res = await _apiClient.patch(
          '/shopping-notes/${item.id}',
          body: {
            'itemName': itemName.trim(),
            'qtyLabel': qtyLabel.trim(),
            'sourceChannel': sourceChannel.apiValue,
            'supplierOrNote': cleanNote.isEmpty ? null : cleanNote,
          },
        );
        final updated = ShoppingNoteItem.fromApi(res.data as Map<String, dynamic>);
        await db.insert(
          'shopping_notes_cache',
          updated.toDbRow(),
          conflictAlgorithm: ConflictAlgorithm.replace,
        );
        return;
      } catch (_) {
        // Jatuh ke update lokal offline
      }
    }

    await db.update(
      'shopping_notes_cache',
      {
        'item_name': itemName.trim(),
        'qty_label': qtyLabel.trim(),
        'source_channel': sourceChannel.apiValue,
        'supplier_or_note': cleanNote.isEmpty ? null : cleanNote,
        'pending_sync': 1,
        'updated_at': nowIso,
      },
      where: 'id = ?',
      whereArgs: [item.id],
    );
  }

  Future<void> deleteNote(ShoppingNoteItem item) async {
    final db = await _database.database;
    if (!item.id.startsWith('local-')) {
      await _apiClient.delete('/shopping-notes/${item.id}');
    }
    await db.delete('shopping_notes_cache', where: 'id = ?', whereArgs: [item.id]);
  }

  Future<int> clearBought() async {
    final res = await _apiClient.post('/shopping-notes/clear-bought', body: const {});
    final db = await _database.database;
    await db.delete('shopping_notes_cache', where: 'is_bought = 1');
    final data = res.data is Map<String, dynamic> ? res.data as Map<String, dynamic> : const {};
    return (data['deletedCount'] as num?)?.toInt() ?? 0;
  }

  static String formatWhatsAppText(
    List<ShoppingNoteItem> items, {
    ShoppingSourceChannel? channelFilter,
  }) {
    final pending = items.where((e) => !e.isBought).toList();
    final header = channelFilter == null
        ? '*DAFTAR BELANJA KULAKAN — CAHAYA MASPUL*'
        : '*DAFTAR BELANJA (${channelFilter.label.toUpperCase()}) — CAHAYA MASPUL*';
    final lines = <String>[header];
    for (var i = 0; i < pending.length; i++) {
      final it = pending[i];
      final ch = channelFilter == null ? ' [${it.sourceChannel.label}]' : '';
      final note = (it.supplierOrNote != null && it.supplierOrNote!.isNotEmpty)
          ? ' — ${it.supplierOrNote}'
          : '';
      lines.add('${i + 1}. ${it.itemName} : ${it.qtyLabel}$ch$note');
    }
    return lines.join('\n');
  }
}
