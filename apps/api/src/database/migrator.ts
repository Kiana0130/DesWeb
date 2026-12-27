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

export const MIGRATIONS_FOLDER = resolve(import.meta.dirname, '../../drizzle');
export const BATCH1_ROLLBACK_SQL_PATH = resolve(
  MIGRATIONS_FOLDER,
  'rollback/0000_batch1_core_schema.down.sql',
);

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

export async function rollbackBatch1OnDisposableDb(connectionString: string): Promise<void> {
  const parsed = new URL(connectionString);
  const dbName = parsed.pathname.replace(/^\//, '');
  if (!/(test|disposable)/i.test(dbName)) {
    throw new Error(
      `Refusing to run Batch 1 rollback on non-disposable database "${dbName}". Database name must include "test" or "disposable".`,
    );
  }

  const rollbackSql = await readFile(BATCH1_ROLLBACK_SQL_PATH, 'utf8');
  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 5_000,
  });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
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
  compositeFkPresent: boolean;
  partialUniqueIndexesPresent: string[];
}

export async function checkBatch1Schema(connectionString: string): Promise<SchemaCheckReport> {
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

    const fkResult = await pool.query<{ conname: string }>(
      `SELECT conname FROM pg_constraint WHERE conname = 'fk_product_units_stock_pool_product' AND contype = 'f'`,
    );

    const idxResult = await pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('uq_product_units_default_web', 'uq_product_codes_active_code', 'idx_products_name_trgm') ORDER BY indexname`,
    );

    return {
      connected: true,
      appliedMigrationsCount: Number(migrationsResult.rows[0]?.count ?? '0'),
      pgTrgmEnabled: extResult.rows.length > 0,
      presentTables,
      missingTables,
      compositeFkPresent: fkResult.rows.length > 0,
      partialUniqueIndexesPresent: idxResult.rows.map((row) => row.indexname),
    };
  } finally {
    await pool.end();
  }
}
