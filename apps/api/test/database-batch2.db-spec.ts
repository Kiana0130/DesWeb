import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  BATCH1_TABLES,
  BATCH2_COMPOSITE_FKS,
  BATCH2_TABLES,
  checkSchema,
  MIGRATIONS_FOLDER,
  rollbackBatch2OnDisposableDb,
  runMigrations,
} from '../src/database/migrator.js';

function resolveBaseDatabaseUrl(): string {
  const apiEnvPath = resolve(import.meta.dirname, '../.env');
  if (existsSync(apiEnvPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(apiEnvPath);
  }
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('DATABASE_URL is required to run Batch 2 migration tests');
  }
  return url;
}

function withDatabaseName(baseUrl: string, databaseName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${databaseName}`;
  return parsed.toString();
}

describe('Tahap A — PostgreSQL 16 Batch 2 Migration, Composite FKs, Constraints & Rollback', () => {
  const baseUrl = resolveBaseDatabaseUrl();
  const adminUrl = withDatabaseName(baseUrl, 'postgres');

  let adminPool: Pool;
  const createdDbs: string[] = [];

  async function createEmptyDb(prefix: string): Promise<{ dbName: string; url: string }> {
    const dbName = `cahaya_maspul_${prefix}_test_${randomBytes(4).toString('hex')}`;
    createdDbs.push(dbName);
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    return { dbName, url: withDatabaseName(baseUrl, dbName) };
  }

  beforeAll(() => {
    adminPool = new Pool({ connectionString: adminUrl, max: 2, connectionTimeoutMillis: 5_000 });
  });

  afterAll(async () => {
    for (const dbName of createdDbs) {
      await adminPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [dbName],
      );
      await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    }
    await adminPool.end();
  });

  it('migrates cleanly from empty DB, creates all 13 Batch 2 + hardening tables + composite FKs + triggers, rolls back cleanly, and re-migrates', async () => {
    const { url } = await createEmptyDb('fresh_b2');
    await runMigrations(url);

    const report = await checkSchema(url);
    expect(report.connected).toBe(true);
    expect(report.appliedMigrationsCount).toBe(3);
    expect(report.missingTables).toEqual([]);
    expect(report.missingBatch2Tables).toEqual([]);
    expect(report.presentTables).toHaveLength(BATCH1_TABLES.length);
    expect(report.presentBatch2Tables).toHaveLength(BATCH2_TABLES.length);
    expect(report.presentBatch2Tables).toContain('owner_approval_token_consumptions');
    expect(report.missingBatch2CompositeFks).toEqual([]);
    expect(report.presentBatch2CompositeFks).toHaveLength(BATCH2_COMPOSITE_FKS.length);
    expect(report.immutabilityTriggersPresent).toEqual(
      expect.arrayContaining([
        'trg_price_histories_append_only',
        'trg_audit_logs_append_only',
        'trg_stock_movements_append_only',
        'trg_sales_no_delete',
        'trg_payments_immutable',
      ]),
    );

    // Rollback ONLY Batch 2 + 0002 -> Batch 1 stays intact
    await rollbackBatch2OnDisposableDb(url);
    const afterRollback = await checkSchema(url);
    expect(afterRollback.presentTables).toHaveLength(11);
    expect(afterRollback.presentBatch2Tables).toHaveLength(0);
    expect(afterRollback.appliedMigrationsCount).toBe(1);

    // Re-migrate Batch 2 + 0002 cleanly
    await runMigrations(url);
    const afterRemigrate = await checkSchema(url);
    expect(afterRemigrate.presentBatch2Tables).toHaveLength(BATCH2_TABLES.length);
    expect(afterRemigrate.appliedMigrationsCount).toBe(3);
  });

  it('performs incremental migration from Batch 1, initializes NULL store_settings OPEN-02/03 without overwriting existing values, and keeps pin_hash NULL', async () => {
    const { url } = await createEmptyDb('incr_b2');
    const batch1Sql = await readFile(
      resolve(MIGRATIONS_FOLDER, '0000_batch1_core_schema.sql'),
      'utf8',
    );
    const batch2Sql = await readFile(
      resolve(MIGRATIONS_FOLDER, '0001_batch2_operations_schema.sql'),
      'utf8',
    );

    const pool = new Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 5_000 });
    try {
      // Apply Batch 1 only
      for (const stmt of batch1Sql.split('--> statement-breakpoint')) {
        const trimmed = stmt.trim();
        if (trimmed) await pool.query(trimmed);
      }

      // Insert Owner with pin_hash = NULL and store_settings with NULL OPEN-02/03
      const ownerRes = await pool.query<{ id: string }>(
        `INSERT INTO users (username, full_name, password_hash, pin_hash, role)
         VALUES ('owner_incr', 'Owner Incremental', '$argon2id$v=19$m=65536,t=3,p=1$fakehash$fakehash', NULL, 'OWNER')
         RETURNING id`,
      );
      const ownerId = ownerRes.rows[0].id;
      await pool.query(
        `INSERT INTO store_settings (store_name, price_override_policy_mode, max_cashier_discount_pct, updated_by)
         VALUES ('Cahaya Maspul', NULL, NULL, $1)`,
        [ownerId],
      );

      // Apply Batch 2 incrementally
      for (const stmt of batch2Sql.split('--> statement-breakpoint')) {
        const trimmed = stmt.trim();
        if (trimmed) await pool.query(trimmed);
      }

      const settingsAfter = await pool.query<{
        price_override_policy_mode: string | null;
        max_cashier_discount_pct: string | null;
      }>(`SELECT price_override_policy_mode, max_cashier_discount_pct FROM store_settings`);
      expect(settingsAfter.rows[0]).toEqual({
        price_override_policy_mode: 'OWNER_PIN',
        max_cashier_discount_pct: '5.00',
      });

      const ownerAfter = await pool.query<{ pin_hash: string | null }>(
        `SELECT pin_hash FROM users WHERE id = $1`,
        [ownerId],
      );
      expect(ownerAfter.rows[0].pin_hash).toBeNull();

      // Verify custom setting is NOT overwritten if Batch 2 backfill runs again
      await pool.query(`UPDATE store_settings SET max_cashier_discount_pct = 7.50`);
      await pool.query(
        `UPDATE store_settings
         SET price_override_policy_mode = COALESCE(price_override_policy_mode, 'OWNER_PIN'),
             max_cashier_discount_pct = COALESCE(max_cashier_discount_pct, 5.00)
         WHERE price_override_policy_mode IS NULL OR max_cashier_discount_pct IS NULL`,
      );
      const preserved = await pool.query<{ max_cashier_discount_pct: string }>(
        `SELECT max_cashier_discount_pct FROM store_settings`,
      );
      expect(preserved.rows[0].max_cashier_discount_pct).toBe('7.50');
    } finally {
      await pool.end();
    }
  });

  it('enforces Batch 2 composite FKs, CHECK constraints, and immutability triggers directly at PostgreSQL level', async () => {
    const { url } = await createEmptyDb('constraints_b2');
    await runMigrations(url);
    const pool = new Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 5_000 });

    try {
      const ownerId = (
        await pool.query<{ id: string }>(
          `INSERT INTO users (username, full_name, password_hash, role) VALUES ('owner_c', 'Owner', 'hash', 'OWNER') RETURNING id`,
        )
      ).rows[0].id;
      const deviceId = (
        await pool.query<{ id: string }>(
          `INSERT INTO devices (device_identifier, name, status, registered_by) VALUES ($1, 'HP', 'ACTIVE', $2) RETURNING id`,
          [randomUUID(), ownerId],
        )
      ).rows[0].id;
      const catId = (
        await pool.query<{ id: string }>(
          `INSERT INTO categories (name, slug) VALUES ('Sembako', 'sembako') RETURNING id`,
        )
      ).rows[0].id;
      const prodA = (
        await pool.query<{ id: string }>(
          `INSERT INTO products (name, slug, category_id, stock_mode) VALUES ('Prod A', 'prod-a', $1, 'SEPARATE') RETURNING id`,
          [catId],
        )
      ).rows[0].id;
      const prodB = (
        await pool.query<{ id: string }>(
          `INSERT INTO products (name, slug, category_id, stock_mode) VALUES ('Prod B', 'prod-b', $1, 'SHARED') RETURNING id`,
          [catId],
        )
      ).rows[0].id;
      const poolA1 = (
        await pool.query<{ id: string }>(
          `INSERT INTO stock_pools (product_id, name, base_unit) VALUES ($1, 'A1', 'dus') RETURNING id`,
          [prodA],
        )
      ).rows[0].id;
      const poolB1 = (
        await pool.query<{ id: string }>(
          `INSERT INTO stock_pools (product_id, name, base_unit) VALUES ($1, 'B1', 'pcs') RETURNING id`,
          [prodB],
        )
      ).rows[0].id;
      const unitA = (
        await pool.query<{ id: string }>(
          `INSERT INTO product_units (product_id, stock_pool_id, name, unit_symbol, deduction_qty, sell_price) VALUES ($1, $2, 'Dus', 'dus', 1.000, 50000) RETURNING id`,
          [prodA, poolA1],
        )
      ).rows[0].id;

      // 1. package_breaks rejects cross-product pool (composite FK) and identical pool (CHECK)
      await expect(
        pool.query(
          `INSERT INTO package_breaks (product_id, source_pool_id, target_pool_id, source_qty_deducted, conversion_factor, target_qty_added, transferred_unit_cost, actor_id)
           VALUES ($1, $2, $3, 1.000, 10.000, 10.000, 5000.0000, $4)`,
          [prodA, poolA1, poolB1, ownerId],
        ),
      ).rejects.toMatchObject({ code: '23503', constraint: 'fk_package_breaks_target_pool_product' });

      await expect(
        pool.query(
          `INSERT INTO package_breaks (product_id, source_pool_id, target_pool_id, source_qty_deducted, conversion_factor, target_qty_added, transferred_unit_cost, actor_id)
           VALUES ($1, $2, $2, 1.000, 10.000, 10.000, 5000.0000, $3)`,
          [prodA, poolA1, ownerId],
        ),
      ).rejects.toMatchObject({ code: '23514', constraint: 'chk_package_breaks_distinct_pools' });

      // 2. sale_items rejects mismatched (product_unit_id, product_id, stock_pool_id)
      const saleId = (
        await pool.query<{ id: string }>(
          `INSERT INTO sales (receipt_number, cashier_id, device_id, subtotal_amount, total_amount, total_cost_amount, gross_profit_estimate)
           VALUES ('POS-TEST-1', $1, $2, 50000, 50000, 40000, 10000) RETURNING id`,
          [ownerId, deviceId],
        )
      ).rows[0].id;

      await expect(
        pool.query(
          `INSERT INTO sale_items (sale_id, product_id, product_unit_id, stock_pool_id, product_name_snapshot, unit_name_snapshot, qty, deduction_qty_snapshot, base_qty_deducted, default_unit_price, final_unit_price, avg_unit_cost_snapshot, line_cost_total, line_subtotal)
           VALUES ($1, $2, $3, $4, 'Prod A', 'Dus', 1.000, 1.000, 1.000, 50000, 50000, 40000.0000, 40000, 50000)`,
          [saleId, prodA, unitA, poolB1],
        ),
      ).rejects.toMatchObject({ code: '23503', constraint: 'fk_sale_items_product_unit_full' });

      // 3. sales DELETE blocked by trigger
      await expect(pool.query(`DELETE FROM sales WHERE id = $1`, [saleId])).rejects.toThrow(
        /cannot be deleted/i,
      );

      // 4. stock_movements append-only trigger blocks UPDATE and DELETE
      const movId = (
        await pool.query<{ id: string }>(
          `INSERT INTO stock_movements (stock_pool_id, pool_seq, movement_type, qty_delta, reserved_delta, on_hand_before, on_hand_after, reserved_before, reserved_after, unit_cost_snapshot, avg_cost_before, avg_cost_after, reference_type, reference_id, actor_id)
           VALUES ($1, 1, 'OPENING_BALANCE', 10.000, 0.000, 0.000, 10.000, 0.000, 0.000, 40000.0000, 0.0000, 40000.0000, 'OPENING', $2, $3) RETURNING id`,
          [poolA1, randomUUID(), ownerId],
        )
      ).rows[0].id;

      await expect(
        pool.query(`UPDATE stock_movements SET qty_delta = 20.000 WHERE id = $1`, [movId]),
      ).rejects.toThrow(/append-only/i);
      await expect(
        pool.query(`DELETE FROM stock_movements WHERE id = $1`, [movId]),
      ).rejects.toThrow(/append-only/i);

      // 5. payments COMPLETED immutability trigger blocks UPDATE and DELETE
      const payId = (
        await pool.query<{ id: string }>(
          `INSERT INTO payments (sale_id, direction, method, status, amount, tendered_amount, change_amount, recorded_by, paid_at)
           VALUES ($1, 'IN', 'CASH', 'COMPLETED', 50000, 50000, 0, $2, NOW()) RETURNING id`,
          [saleId, ownerId],
        )
      ).rows[0].id;

      await expect(
        pool.query(`UPDATE payments SET status = 'CANCELLED', cancelled_at = NOW(), paid_at = NULL WHERE id = $1`, [payId]),
      ).rejects.toThrow(/immutable/i);
      await expect(pool.query(`DELETE FROM payments WHERE id = $1`, [payId])).rejects.toThrow(
        /immutable/i,
      );

      // 6. web_orders rejects non-NULL cost snapshot while status != 'selesai'
      await expect(
        pool.query(
          `INSERT INTO web_orders (order_number, customer_name, customer_phone, order_status, subtotal_amount, total_amount, total_cost_amount, gross_profit_estimate)
           VALUES ('WEB-BAD-1', 'Budi', '0812345678', 'baru', 50000, 50000, 40000, 10000)`,
        ),
      ).rejects.toMatchObject({
        code: '23514',
        constraint: 'chk_web_orders_cost_snapshot_on_complete',
      });
    } finally {
      await pool.end();
    }
  });
});
