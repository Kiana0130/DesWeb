import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

/// Manajemen SQLite lokal aplikasi POS Android Cahaya Maspul.
///
/// Penting:
/// - Cloud PostgreSQL adalah satu-satunya Single Source of Truth.
/// - SQLite HANYA menyimpan:
///   1. Cache katalog terakhir (`categories_cache`, `products_cache`, `stock_pools_cache`,
///      `product_units_cache`, `product_codes_cache`, `sync_metadata`)
///   2. Draft keranjang lokal (`draft_cart_items` — TANPA `approvalToken` maupun `ownerPin`)
///   3. Metadata pending checkout (`pending_checkouts`) untuk pemulihan retry idempotency
///      setelah timeout atau restart aplikasi.
///   4. Profil printer thermal (`printer_profiles`) dan histori pekerjaan cetak (`print_jobs`)
///      pada skema v2 (TANPA credential/token sensitif).
class PosDatabase {
  PosDatabase({
    this.databasePathOverride,
    DatabaseFactory? databaseFactoryOverride,
  }) : _databaseFactory = databaseFactoryOverride;

  static const int schemaVersion = 3;
  static const String _dbFileName = 'cahaya_maspul_pos_v1.db';

  final String? databasePathOverride;
  final DatabaseFactory? _databaseFactory;
  Database? _db;

  Future<Database> get database async {
    if (_db != null && _db!.isOpen) return _db!;
    _db = await _openWithCorruptionRecovery();
    return _db!;
  }

  Future<Database> _openWithCorruptionRecovery() async {
    final factory = _databaseFactory ?? databaseFactory;
    final dbPath = databasePathOverride ?? p.join(await factory.getDatabasesPath(), _dbFileName);

    try {
      return await factory.openDatabase(
        dbPath,
        options: OpenDatabaseOptions(
          version: schemaVersion,
          onConfigure: (db) async {
            await db.execute('PRAGMA foreign_keys = ON');
          },
          onCreate: _onCreate,
          onUpgrade: _onUpgrade,
        ),
      );
    } catch (_) {
      // Penanganan aman bila file SQLite korup: bangun ulang database lokal
      // tanpa menyentuh sesi/UUID di Android Keystore.
      if (dbPath != inMemoryDatabasePath) {
        await factory.deleteDatabase(dbPath);
      }
      return factory.openDatabase(
        dbPath,
        options: OpenDatabaseOptions(
          version: schemaVersion,
          onConfigure: (db) async {
            await db.execute('PRAGMA foreign_keys = ON');
          },
          onCreate: _onCreate,
          onUpgrade: _onUpgrade,
        ),
      );
    }
  }

  Future<void> _onCreate(Database db, int version) async {
    await db.execute('''
      CREATE TABLE categories_cache (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        slug TEXT NOT NULL,
        icon TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      )
    ''');

    await db.execute('''
      CREATE TABLE products_cache (
        id TEXT PRIMARY KEY,
        sku TEXT,
        name TEXT NOT NULL,
        slug TEXT NOT NULL,
        category_id TEXT NOT NULL,
        description TEXT,
        image_url TEXT,
        stock_mode TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      )
    ''');
    await db.execute('CREATE INDEX idx_products_cache_name ON products_cache (name)');
    await db.execute('CREATE INDEX idx_products_cache_category ON products_cache (category_id, is_active)');

    await db.execute('''
      CREATE TABLE stock_pools_cache (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL,
        name TEXT NOT NULL,
        base_unit TEXT NOT NULL,
        cached_available_qty TEXT NOT NULL DEFAULT '0.000',
        is_active INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      )
    ''');
    await db.execute('CREATE INDEX idx_stock_pools_cache_product ON stock_pools_cache (product_id)');

    await db.execute('''
      CREATE TABLE product_units_cache (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL,
        stock_pool_id TEXT NOT NULL,
        name TEXT NOT NULL,
        unit_symbol TEXT NOT NULL,
        deduction_qty TEXT NOT NULL,
        sell_price INTEGER NOT NULL,
        original_price INTEGER,
        allow_fractional_qty INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      )
    ''');
    await db.execute('CREATE INDEX idx_product_units_cache_product ON product_units_cache (product_id, is_active)');

    await db.execute('''
      CREATE TABLE product_codes_cache (
        id TEXT PRIMARY KEY,
        product_unit_id TEXT NOT NULL,
        code TEXT NOT NULL,
        code_type TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      )
    ''');
    await db.execute('CREATE INDEX idx_product_codes_cache_code ON product_codes_cache (code, is_active)');
    await db.execute('CREATE INDEX idx_product_codes_cache_unit ON product_codes_cache (product_unit_id)');

    await db.execute('''
      CREATE TABLE sync_metadata (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )
    ''');

    await db.execute('''
      CREATE TABLE draft_cart_items (
        product_unit_id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL,
        product_name TEXT NOT NULL,
        unit_name TEXT NOT NULL,
        unit_symbol TEXT NOT NULL,
        qty_milli INTEGER NOT NULL,
        default_unit_price INTEGER NOT NULL,
        allow_fractional_qty INTEGER NOT NULL DEFAULT 0,
        code_scanned TEXT,
        override_price INTEGER,
        override_reason TEXT,
        updated_at TEXT NOT NULL
      )
    ''');

    await db.execute('''
      CREATE TABLE pending_checkouts (
        idempotency_key TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        payload_fingerprint TEXT NOT NULL,
        total_amount INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at TEXT NOT NULL,
        last_attempt_at TEXT,
        last_error TEXT
      )
    ''');

    await _createPrinterTablesV2(db);
    await _createShoppingNotesTableV3(db);
  }

  Future<void> _onUpgrade(Database db, int oldVersion, int newVersion) async {
    if (oldVersion < 2) {
      await _createPrinterTablesV2(db);
    }
    if (oldVersion < 3) {
      await _createShoppingNotesTableV3(db);
    }
  }

  Future<void> _createShoppingNotesTableV3(Database db) async {
    await db.execute('''
      CREATE TABLE IF NOT EXISTS shopping_notes_cache (
        id TEXT PRIMARY KEY,
        product_id TEXT,
        item_name TEXT NOT NULL,
        qty_label TEXT NOT NULL,
        source_channel TEXT NOT NULL DEFAULT 'BENGALON',
        supplier_or_note TEXT,
        is_bought INTEGER NOT NULL DEFAULT 0,
        created_by_name TEXT NOT NULL DEFAULT '',
        checked_by_name TEXT,
        pending_sync INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      )
    ''');
    await db.execute(
      'CREATE INDEX IF NOT EXISTS idx_shopping_notes_cache_status ON shopping_notes_cache (is_bought, source_channel, updated_at DESC)',
    );
  }

  Future<void> _createPrinterTablesV2(Database db) async {
    await db.execute('''
      CREATE TABLE IF NOT EXISTS printer_profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        vendor_preset TEXT NOT NULL,
        connection_type TEXT NOT NULL,
        device_address TEXT NOT NULL,
        device_label TEXT,
        usb_vendor_id INTEGER,
        usb_product_id INTEGER,
        paper_width_mm INTEGER NOT NULL DEFAULT 58,
        chars_per_line INTEGER NOT NULL DEFAULT 32,
        feed_lines INTEGER NOT NULL DEFAULT 3,
        density_level INTEGER NOT NULL DEFAULT 1,
        supports_cut INTEGER NOT NULL DEFAULT 1,
        supports_status_query INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 0,
        last_connection_status TEXT NOT NULL DEFAULT 'DISCONNECTED',
        last_connected_at TEXT,
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    ''');
    await db.execute(
      'CREATE INDEX IF NOT EXISTS idx_printer_profiles_active ON printer_profiles (is_active, updated_at DESC)',
    );

    await db.execute('''
      CREATE TABLE IF NOT EXISTS print_jobs (
        id TEXT PRIMARY KEY,
        sale_id TEXT,
        receipt_number TEXT NOT NULL,
        printer_profile_id TEXT,
        printer_name_snapshot TEXT NOT NULL,
        connection_type TEXT NOT NULL,
        paper_width_mm INTEGER NOT NULL,
        status TEXT NOT NULL,
        attempt_count INTEGER NOT NULL DEFAULT 1,
        is_reprint INTEGER NOT NULL DEFAULT 0,
        is_test_print INTEGER NOT NULL DEFAULT 0,
        error_code TEXT,
        error_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT
      )
    ''');
    await db.execute(
      'CREATE INDEX IF NOT EXISTS idx_print_jobs_sale_created ON print_jobs (sale_id, created_at DESC)',
    );
    await db.execute(
      'CREATE INDEX IF NOT EXISTS idx_print_jobs_status ON print_jobs (status)',
    );
  }

  Future<void> clearCatalogCache() async {
    final db = await database;
    await db.transaction((txn) async {
      await txn.delete('product_codes_cache');
      await txn.delete('product_units_cache');
      await txn.delete('stock_pools_cache');
      await txn.delete('products_cache');
      await txn.delete('categories_cache');
      await txn.delete('sync_metadata');
    });
  }

  Future<void> close() async {
    if (_db != null && _db!.isOpen) {
      await _db!.close();
    }
    _db = null;
  }
}

