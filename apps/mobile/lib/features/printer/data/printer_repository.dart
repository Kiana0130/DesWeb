import 'package:sqflite/sqflite.dart';

import '../../../core/database/pos_database.dart';
import '../domain/printer_models.dart';

/// Persistensi SQLite untuk profil printer (`printer_profiles`) dan histori pekerjaan
/// cetak (`print_jobs`). Tidak pernah menyimpan credential atau token sesi.
class PrinterRepository {
  PrinterRepository({required this._database});

  final PosDatabase _database;

  Future<List<PrinterProfile>> listProfiles() async {
    final db = await _database.database;
    final rows = await db.query(
      'printer_profiles',
      orderBy: 'is_active DESC, updated_at DESC, name ASC',
    );
    return rows.map(PrinterProfile.fromDb).toList();
  }

  Future<PrinterProfile?> getActiveProfile() async {
    final db = await _database.database;
    final rows = await db.query(
      'printer_profiles',
      where: 'is_active = 1',
      limit: 1,
    );
    if (rows.isEmpty) return null;
    return PrinterProfile.fromDb(rows.first);
  }

  Future<void> saveProfile(PrinterProfile profile, {bool makeActive = false}) async {
    final db = await _database.database;
    await db.transaction((txn) async {
      final existingCount = Sqflite.firstIntValue(
            await txn.rawQuery('SELECT COUNT(*) FROM printer_profiles'),
          ) ??
          0;
      final shouldActivate = makeActive || profile.isActive || existingCount == 0;
      if (shouldActivate) {
        await txn.update('printer_profiles', {'is_active': 0});
      }
      final toSave = profile.copyWith(isActive: shouldActivate);
      await txn.insert(
        'printer_profiles',
        toSave.toDbRow(),
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
    });
  }

  Future<void> setActiveProfile(String profileId) async {
    final db = await _database.database;
    final now = DateTime.now().toUtc().toIso8601String();
    await db.transaction((txn) async {
      await txn.update('printer_profiles', {'is_active': 0});
      await txn.update(
        'printer_profiles',
        {'is_active': 1, 'updated_at': now},
        where: 'id = ?',
        whereArgs: [profileId],
      );
    });
  }

  Future<void> updateConnectionState(
    String profileId, {
    required PrinterConnectionStatus status,
    String? error,
  }) async {
    final db = await _database.database;
    final now = DateTime.now().toUtc().toIso8601String();
    await db.update(
      'printer_profiles',
      {
        'last_connection_status': status.code,
        if (status == PrinterConnectionStatus.connected) 'last_connected_at': now,
        'last_error': status == PrinterConnectionStatus.connected ? null : error,
        'updated_at': now,
      },
      where: 'id = ?',
      whereArgs: [profileId],
    );
  }

  Future<void> deleteProfile(String profileId) async {
    final db = await _database.database;
    await db.transaction((txn) async {
      final deleted = await txn.query(
        'printer_profiles',
        where: 'id = ?',
        whereArgs: [profileId],
        limit: 1,
      );
      await txn.delete('printer_profiles', where: 'id = ?', whereArgs: [profileId]);
      final wasActive = deleted.isNotEmpty && ((deleted.first['is_active'] as num?)?.toInt() == 1);
      if (wasActive) {
        final next = await txn.query(
          'printer_profiles',
          orderBy: 'updated_at DESC',
          limit: 1,
        );
        if (next.isNotEmpty) {
          await txn.update(
            'printer_profiles',
            {'is_active': 1},
            where: 'id = ?',
            whereArgs: [next.first['id']],
          );
        }
      }
    });
  }

  Future<void> insertPrintJob(PrintJob job) async {
    final db = await _database.database;
    await db.insert(
      'print_jobs',
      job.toDbRow(),
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<void> updatePrintJobStatus(
    String jobId, {
    required PrintJobStatus status,
    String? errorCode,
    String? errorMessage,
  }) async {
    final db = await _database.database;
    final now = DateTime.now().toUtc().toIso8601String();
    await db.update(
      'print_jobs',
      {
        'status': status.code,
        'error_code': errorCode,
        'error_message': errorMessage,
        'updated_at': now,
        if (status.isTerminal) 'completed_at': now,
      },
      where: 'id = ?',
      whereArgs: [jobId],
    );
  }

  Future<List<PrintJob>> listPrintJobsForSale(String saleId) async {
    final db = await _database.database;
    final rows = await db.query(
      'print_jobs',
      where: 'sale_id = ?',
      whereArgs: [saleId],
      orderBy: 'created_at DESC',
    );
    return rows.map(PrintJob.fromDb).toList();
  }

  Future<List<PrintJob>> listRecentPrintJobs({int limit = 30}) async {
    final db = await _database.database;
    final rows = await db.query(
      'print_jobs',
      orderBy: 'created_at DESC',
      limit: limit,
    );
    return rows.map(PrintJob.fromDb).toList();
  }

  /// Saat aplikasi restart setelah sempat berhenti di tengah cetak (`PRINTING`),
  /// tandai job tersebut sebagai `UNKNOWN` dan JANGAN pernah auto-retry otomatis.
  Future<int> markInterruptedPrintingJobsAsUnknown() async {
    final db = await _database.database;
    final now = DateTime.now().toUtc().toIso8601String();
    return db.update(
      'print_jobs',
      {
        'status': PrintJobStatus.unknown.code,
        'error_code': PrinterFailureCode.unknownMidPrint.code,
        'error_message':
            'Aplikasi terhenti saat proses cetak berlangsung. Periksa struk fisik sebelum mencetak ulang secara manual.',
        'updated_at': now,
        'completed_at': now,
      },
      where: 'status = ?',
      whereArgs: [PrintJobStatus.printing.code],
    );
  }
}
