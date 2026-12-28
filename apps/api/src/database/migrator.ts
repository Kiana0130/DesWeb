import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

import { sanitizeDatabaseError } from './database.provider.js';
import * as schema from './schema/index.js';

export const BATCH1_TABLES = [
  'users',
  'store_settings',
  'devices',
  'refresh_tokens',
  'categories',
  'products',
  'stock_pools',
  'product_units',
  'product_codes',
  'price_histories',
  'audit_logs',
] as const;

export const BATCH2_TABLES = [
  'stock_movements',
  'package_breaks',
  'purchases',
  'purchase_items',
  'sales',
  'sale_items',
  'sale_returns',
  'sale_return_items',
  'web_orders',
  'web_order_items',
  'payments',
  'idempotency_records',
  'owner_approval_token_consumptions',
] as const;

export const ALL_TABLES = [...BATCH1_TABLES, ...BATCH2_TABLES] as const;

export const BATCH2_COMPOSITE_FKS = [
  'fk_package_breaks_source_pool_product',
  'fk_package_breaks_target_pool_product',
  'fk_purchase_items_stock_pool_product',
  'fk_purchase_items_product_unit_full',
  'fk_sale_items_product_unit_full',
  'fk_sale_return_items_return_sale',
  'fk_sale_return_items_item_sale',
  'fk_web_order_items_product_unit_full',
] as const;

export const MIGRATIONS_FOLDER = resolve(import.meta.dirname, '../../drizzle');
export const BATCH1_ROLLBACK_SQL_PATH = resolve(
  MIGRATIONS_FOLDER,
  'rollback/0000_batch1_core_schema.down.sql',
);
export const BATCH2_ROLLBACK_SQL_PATH = resolve(
  MIGRATIONS_FOLDER,
  'rollback/0001_batch2_operations_schema.down.sql',
);
export const MIGRATION_0002_ROLLBACK_SQL_PATH = resolve(
  MIGRATIONS_FOLDER,
  'rollback/0002_owner_approval_token_consumptions.down.sql',
);

function assertDisposableDatabaseName(connectionString: string, operation: string): void {
  const parsed = new URL(connectionString);
  const dbName = parsed.pathname.replace(/^\//, '');
  if (!/(test|disposable)/i.test(dbName)) {
    throw new Error(
      `Refusing to run ${operation} on non-disposable database "${dbName}". Database name must include "test" or "disposable".`,
    );
  }
}

export async function runMigrations(connectionString: string): Promise<void> {
  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 5_000,
  });

  try {
    const db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  } catch (error: unknown) {
    // eslint-disable-next-line preserve-caught-error -- intentionally omit raw pg error to prevent leaking credentials or connection URI
    throw new Error(`Migration failed: ${sanitizeDatabaseError(error)}`);
  } finally {
    await pool.end();
  }
}

export async function rollbackBatch2OnDisposableDb(connectionString: string): Promise<void> {
  assertDisposableDatabaseName(connectionString, 'Batch 2 rollback');

  const migration0002RollbackSql = await readFile(MIGRATION_0002_ROLLBACK_SQL_PATH, 'utf8');
  const rollbackSql = await readFile(BATCH2_ROLLBACK_SQL_PATH, 'utf8');
  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 5_000,
  });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(migration0002RollbackSql);
    await client.query(rollbackSql);
    // Keep only Batch 1 migration record (earliest row) so incremental re-migration re-applies Batch 2 + 0002 cleanly.
    const hasDrizzleTable = await client.query<{ reg: string | null }>(
      `SELECT to_regclass('drizzle.__drizzle_migrations') AS reg`,
    );
    if (hasDrizzleTable.rows[0]?.reg) {
      await client.query(`
        DELETE FROM drizzle.__drizzle_migrations
        WHERE id NOT IN (
          SELECT id FROM drizzle.__drizzle_migrations ORDER BY created_at ASC, id ASC LIMIT 1
        )
      `);
    }
    await client.query('COMMIT');
  } catch (error: unknown) {
    await client.query('ROLLBACK');
    // eslint-disable-next-line preserve-caught-error -- intentionally omit raw pg error to prevent leaking credentials or connection URI
    throw new Error(`Batch 2 rollback failed: ${sanitizeDatabaseError(error)}`);
  } finally {
    client.release();
    await pool.end();
  }
}

export async function rollbackBatch1OnDisposableDb(connectionString: string): Promise<void> {
  assertDisposableDatabaseName(connectionString, 'Batch 1 rollback');

  const migration0002RollbackSql = await readFile(MIGRATION_0002_ROLLBACK_SQL_PATH, 'utf8');
  const batch2RollbackSql = await readFile(BATCH2_ROLLBACK_SQL_PATH, 'utf8');
  const rollbackSql = await readFile(BATCH1_ROLLBACK_SQL_PATH, 'utf8');
  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 5_000,
  });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(migration0002RollbackSql);
    await client.query(batch2RollbackSql);
    await client.query(rollbackSql);
    await client.query('DROP SCHEMA IF EXISTS "drizzle" CASCADE');
    await client.query('COMMIT');
  } catch (error: unknown) {
    await client.query('ROLLBACK');
    // eslint-disable-next-line preserve-caught-error -- intentionally omit raw pg error to prevent leaking credentials or connection URI
    throw new Error(`Rollback failed: ${sanitizeDatabaseError(error)}`);
  } finally {
    client.release();
    await pool.end();
  }
}

export interface SchemaCheckReport {
  connected: boolean;
  appliedMigrationsCount: number;
  pgTrgmEnabled: boolean;
  presentTables: string[];
  missingTables: string[];
  presentBatch2Tables: string[];
  missingBatch2Tables: string[];
  compositeFkPresent: boolean;
  presentBatch2CompositeFks: string[];
  missingBatch2CompositeFks: string[];
  partialUniqueIndexesPresent: string[];
  immutabilityTriggersPresent: string[];
}

export async function checkSchema(connectionString: string): Promise<SchemaCheckReport> {
  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 5_000,
  });

  try {
    await pool.query('SELECT 1');

    const migrationsResult = await pool.query<{ count: string }>(`
      SELECT CASE
        WHEN to_regclass('drizzle.__drizzle_migrations') IS NULL THEN '0'
        ELSE (SELECT COUNT(*)::text FROM drizzle.__drizzle_migrations)
      END AS count
    `);

    const extResult = await pool.query<{ extname: string }>(
      `SELECT extname FROM pg_extension WHERE extname = 'pg_trgm'`,
    );

    const tablesResult = await pool.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
    );
    const presentSet = new Set(tablesResult.rows.map((row) => row.tablename));
    const presentTables = BATCH1_TABLES.filter((table) => presentSet.has(table));
    const missingTables = BATCH1_TABLES.filter((table) => !presentSet.has(table));
    const presentBatch2Tables = BATCH2_TABLES.filter((table) => presentSet.has(table));
    const missingBatch2Tables = BATCH2_TABLES.filter((table) => !presentSet.has(table));

    const fkResult = await pool.query<{ conname: string }>(
      `SELECT conname FROM pg_constraint WHERE contype = 'f' AND conname = ANY($1::text[]) ORDER BY conname`,
      [['fk_product_units_stock_pool_product', ...BATCH2_COMPOSITE_FKS]],
    );
    const fkSet = new Set(fkResult.rows.map((row) => row.conname));
    const presentBatch2CompositeFks = BATCH2_COMPOSITE_FKS.filter((fk) => fkSet.has(fk));
    const missingBatch2CompositeFks = BATCH2_COMPOSITE_FKS.filter((fk) => !fkSet.has(fk));

    const idxResult = await pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('uq_product_units_default_web', 'uq_product_codes_active_code', 'idx_products_name_trgm', 'idx_web_orders_active_reserved', 'idx_idempotency_processing_lease') ORDER BY indexname`,
    );

    const triggerResult = await pool.query<{ tgname: string }>(
      `SELECT DISTINCT tgname FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_price_histories_append_only', 'trg_audit_logs_append_only', 'trg_stock_movements_append_only', 'trg_sales_no_delete', 'trg_payments_immutable') ORDER BY tgname`,
    );

    return {
      connected: true,
      appliedMigrationsCount: Number(migrationsResult.rows[0]?.count ?? '0'),
      pgTrgmEnabled: extResult.rows.length > 0,
      presentTables,
      missingTables,
      presentBatch2Tables,
      missingBatch2Tables,
      compositeFkPresent: fkSet.has('fk_product_units_stock_pool_product'),
      presentBatch2CompositeFks,
      missingBatch2CompositeFks,
      partialUniqueIndexesPresent: idxResult.rows.map((row) => row.indexname),
      immutabilityTriggersPresent: triggerResult.rows.map((row) => row.tgname),
    };
  } finally {
    await pool.end();
  }
}

export const checkBatch1Schema = checkSchema;
