import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  BATCH1_TABLES,
  checkBatch1Schema,
  rollbackBatch1OnDisposableDb,
  runMigrations,
} from '../src/database/migrator.js';
import * as schema from '../src/database/schema/index.js';

function resolveBaseDatabaseUrl(): string {
  const apiEnvPath = resolve(import.meta.dirname, '../.env');
  if (existsSync(apiEnvPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(apiEnvPath);
  }
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('DATABASE_URL is required in apps/api/.env or environment to run test:db');
  }
  return url;
}

function withDatabaseName(baseUrl: string, databaseName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${databaseName}`;
  return parsed.toString();
}

function unwrapPgError(error: unknown): { code?: string; constraint?: string; message?: string } {
  if (error && typeof error === 'object') {
    const err = error as { cause?: unknown; code?: string; constraint?: string; message?: string };
    if (err.cause && typeof err.cause === 'object') {
      return err.cause;
    }
    return err;
  }
  return {};
}

async function expectPgError(
  promise: Promise<unknown>,
  expected: { code?: string; constraint?: string; messageMatch?: RegExp },
): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeDefined();
  const pgErr = unwrapPgError(caught);
  if (expected.code) {
    expect(pgErr.code).toBe(expected.code);
  }
  if (expected.constraint) {
    expect(pgErr.constraint).toBe(expected.constraint);
  }
  if (expected.messageMatch) {
    expect(pgErr.message ?? '').toMatch(expected.messageMatch);
  }
}

describe('PostgreSQL 16 Batch 1 Migration, Constraints & Composite FKs (Integration)', () => {
  const baseUrl = resolveBaseDatabaseUrl();
  const adminUrl = withDatabaseName(baseUrl, 'postgres');
  const disposableDbName = `cahaya_maspul_test_${randomBytes(4).toString('hex')}`;
  const disposableUrl = withDatabaseName(baseUrl, disposableDbName);

  let adminPool: Pool;
  let testPool: Pool;
  let db: NodePgDatabase<typeof schema>;

  let ownerId: string;
  let cashierId: string;
  let deviceId: string;
  let categoryId: string;
  let productAId: string;
  let productBId: string;
  let poolAId: string;
  let poolBId: string;
  let unitAId: string;

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: adminUrl, max: 2, connectionTimeoutMillis: 5_000 });
    await adminPool.query(`CREATE DATABASE "${disposableDbName}"`);

    await runMigrations(disposableUrl);

    testPool = new Pool({ connectionString: disposableUrl, max: 5, connectionTimeoutMillis: 5_000 });
    db = drizzle(testPool, { schema });
  });

  afterAll(async () => {
    if (testPool) {
      await testPool.end();
    }
    if (adminPool) {
      await adminPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [disposableDbName],
      );
      await adminPool.query(`DROP DATABASE IF EXISTS "${disposableDbName}"`);
      await adminPool.end();
    }
  });

  describe('A. Migration & Schema Verification', () => {
    it('creates all 11 Batch 1 tables, pg_trgm extension, composite FK, and partial unique indexes', async () => {
      const report = await checkBatch1Schema(disposableUrl);

      expect(report.connected).toBe(true);
      expect(report.appliedMigrationsCount).toBe(3);
      expect(report.pgTrgmEnabled).toBe(true);
      expect(report.missingTables).toEqual([]);
      expect(report.presentTables).toHaveLength(11);
      expect([...report.presentTables].sort()).toEqual([...BATCH1_TABLES].sort());
      expect(report.compositeFkPresent).toBe(true);
      expect(report.partialUniqueIndexesPresent).toEqual(
        expect.arrayContaining([
          'idx_products_name_trgm',
          'uq_product_codes_active_code',
          'uq_product_units_default_web',
        ]),
      );

      // Batch 1 (11) + Batch 2 & Hardening (13) = 24 tables total
      const allTables = await testPool.query<{ tablename: string }>(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
      );
      expect(allTables.rows).toHaveLength(24);
    });

    it('is idempotent when running migrations a second time', async () => {
      await expect(runMigrations(disposableUrl)).resolves.toBeUndefined();

      const report = await checkBatch1Schema(disposableUrl);
      expect(report.appliedMigrationsCount).toBe(3);
      expect(report.presentTables).toHaveLength(11);
    });
  });

  describe('B. Store Settings Singleton & Defaults', () => {
    it('applies default max_active_pos_devices=5, timezone=Asia/Makassar, OPEN-02/03 defaults, and enforces singleton + bounds', async () => {
      const [inserted] = await db
        .insert(schema.storeSettings)
        .values({ storeName: 'Cahaya Maspul' })
        .returning();

      expect(inserted.singletonGuard).toBe(true);
      expect(inserted.maxActivePosDevices).toBe(5);
      expect(inserted.timezone).toBe('Asia/Makassar');
      expect(inserted.priceOverridePolicyMode).toBe('OWNER_PIN');
      expect(inserted.maxCashierDiscountPct).toBe('5.00');
      expect(inserted.maxCashierDiscountAmount).toBeNull();

      // Reject second row (singleton_guard UNIQUE)
      await expect(
        db.insert(schema.storeSettings).values({ storeName: 'Duplicate Store' }),
      ).rejects.toThrow();

      // Reject singleton_guard = false (CHECK)
      await expect(
        testPool.query(
          `INSERT INTO store_settings (singleton_guard, store_name) VALUES (false, 'Invalid')`,
        ),
      ).rejects.toThrow();

      // Reject max_active_pos_devices < 1
      await expect(
        testPool.query(`UPDATE store_settings SET max_active_pos_devices = 0 WHERE id = $1`, [
          inserted.id,
        ]),
      ).rejects.toThrow();

      // Reject invalid discount pct > 100 or negative amount
      await expect(
        testPool.query(`UPDATE store_settings SET max_cashier_discount_pct = 101 WHERE id = $1`, [
          inserted.id,
        ]),
      ).rejects.toThrow();
      await expect(
        testPool.query(
          `UPDATE store_settings SET max_cashier_discount_amount = -1 WHERE id = $1`,
          [inserted.id],
        ),
      ).rejects.toThrow();
    });
  });

  describe('C. Users, Devices & Refresh Tokens', () => {
    it('validates user roles, lowercase username, device UUID uniqueness, and device statuses', async () => {
      const [owner] = await db
        .insert(schema.users)
        .values({
          username: 'owner_test',
          fullName: 'Owner Uji',
          passwordHash: '$argon2id$placeholder_hash_owner',
          role: 'OWNER',
        })
        .returning();
      ownerId = owner.id;

      const [cashier] = await db
        .insert(schema.users)
        .values({
          username: 'kasir_test',
          fullName: 'Kasir Uji',
          passwordHash: '$argon2id$placeholder_hash_cashier',
          role: 'CASHIER',
        })
        .returning();
      cashierId = cashier.id;

      // Reject invalid role
      await expect(
        db.insert(schema.users).values({
          username: 'admin_bad',
          fullName: 'Invalid Role',
          passwordHash: 'hash',
          role: 'ADMIN',
        }),
      ).rejects.toThrow();

      // Reject uppercase username
      await expect(
        db.insert(schema.users).values({
          username: 'UpperCaseUser',
          fullName: 'Bad Username',
          passwordHash: 'hash',
          role: 'CASHIER',
        }),
      ).rejects.toThrow();

      const devUuid = randomUUID();
      const [device] = await db
        .insert(schema.devices)
        .values({
          deviceIdentifier: devUuid,
          name: 'HP Kasir 1',
          status: 'PENDING',
          registeredBy: cashierId,
        })
        .returning();
      deviceId = device.id;
      expect(device.platform).toBe('ANDROID');

      // Reject duplicate device_identifier
      await expect(
        db.insert(schema.devices).values({
          deviceIdentifier: devUuid,
          name: 'HP Duplikat',
          status: 'PENDING',
          registeredBy: cashierId,
        }),
      ).rejects.toThrow();

      // Reject invalid device status
      await expect(
        db.insert(schema.devices).values({
          deviceIdentifier: randomUUID(),
          name: 'HP Status Salah',
          status: 'SUSPENDED',
          registeredBy: cashierId,
        }),
      ).rejects.toThrow();

      // Verify refresh_tokens self-referencing FK works
      const [token1] = await db
        .insert(schema.refreshTokens)
        .values({
          userId: cashierId,
          deviceId,
          tokenHash: 'a'.repeat(64),
          expiresAt: new Date(Date.now() + 86_400_000),
        })
        .returning();
      const [token2] = await db
        .insert(schema.refreshTokens)
        .values({
          userId: cashierId,
          deviceId,
          tokenHash: 'b'.repeat(64),
          expiresAt: new Date(Date.now() + 86_400_000),
        })
        .returning();
      await testPool.query(`UPDATE refresh_tokens SET replaced_by_token_id = $1 WHERE id = $2`, [
        token2.id,
        token1.id,
      ]);
    });
  });

  describe('D. Stock Pool Constraints & Trigram Search', () => {
    it('rejects negative on-hand, negative reserved, reserved > on-hand, target < min, and negative avg_unit_cost', async () => {
      const [category] = await db
        .insert(schema.categories)
        .values({ name: 'Beras', slug: 'beras' })
        .returning();
      categoryId = category.id;

      const [productA] = await db
        .insert(schema.products)
        .values({
          sku: 'BRS-001',
          name: 'Beras Premium 5 kg',
          slug: 'beras-premium-5-kg',
          categoryId,
          stockMode: 'SHARED',
          createdBy: ownerId,
        })
        .returning();
      productAId = productA.id;

      const [productB] = await db
        .insert(schema.products)
        .values({
          sku: 'MNY-001',
          name: 'Minyak Goreng 2 L',
          slug: 'minyak-goreng-2-l',
          categoryId,
          stockMode: 'SEPARATE',
          createdBy: ownerId,
        })
        .returning();
      productBId = productB.id;

      // Verify pg_trgm similarity query runs cleanly
      const trigramResult = await testPool.query<{ name: string }>(
        `SELECT name FROM products WHERE name ILIKE '%Beras%'`,
      );
      expect(trigramResult.rows[0]?.name).toBe('Beras Premium 5 kg');

      const [poolA] = await db
        .insert(schema.stockPools)
        .values({
          productId: productAId,
          name: 'Stok Utama',
          baseUnit: 'pcs',
          onHandQty: '20.000',
          reservedQty: '5.000',
          minStockQty: '5.000',
          targetStockQty: '30.000',
          avgUnitCost: '65000.0000',
        })
        .returning();
      poolAId = poolA.id;
      expect(poolA.avgUnitCost).toBe('65000.0000');

      const [poolB] = await db
        .insert(schema.stockPools)
        .values({
          productId: productBId,
          name: 'Stok Utama',
          baseUnit: 'pcs',
          onHandQty: '10.000',
        })
        .returning();
      poolBId = poolB.id;

      // Negative on_hand_qty
      await expect(
        db.insert(schema.stockPools).values({
          productId: productAId,
          name: 'Negatif OnHand',
          baseUnit: 'pcs',
          onHandQty: '-1.000',
        }),
      ).rejects.toThrow();

      // Negative reserved_qty
      await expect(
        db.insert(schema.stockPools).values({
          productId: productAId,
          name: 'Negatif Reserved',
          baseUnit: 'pcs',
          onHandQty: '10.000',
          reservedQty: '-0.500',
        }),
      ).rejects.toThrow();

      // reserved_qty > on_hand_qty
      await expect(
        db.insert(schema.stockPools).values({
          productId: productAId,
          name: 'Over Reserved',
          baseUnit: 'pcs',
          onHandQty: '5.000',
          reservedQty: '6.000',
        }),
      ).rejects.toThrow();

      // target_stock_qty < min_stock_qty
      await expect(
        db.insert(schema.stockPools).values({
          productId: productAId,
          name: 'Target Kurang',
          baseUnit: 'pcs',
          minStockQty: '10.000',
          targetStockQty: '5.000',
        }),
      ).rejects.toThrow();

      // Negative avg_unit_cost
      await expect(
        db.insert(schema.stockPools).values({
          productId: productAId,
          name: 'Cost Negatif',
          baseUnit: 'pcs',
          avgUnitCost: '-100.0000',
        }),
      ).rejects.toThrow();
    });
  });

  describe('E. Composite Foreign Key Integrity (product_units -> stock_pools)', () => {
    it('rejects Product A unit referencing Product B stock pool directly in PostgreSQL and accepts matching pair', async () => {
      // Cross-product mismatch MUST fail at PostgreSQL composite FK level (SQLSTATE 23503)
      await expectPgError(
        db.insert(schema.productUnits).values({
          productId: productAId,
          stockPoolId: poolBId,
          name: 'Invalid Cross-Pool Unit',
          unitSymbol: 'pcs',
          deductionQty: '1.000',
          sellPrice: 70000,
        }),
        { code: '23503', constraint: 'fk_product_units_stock_pool_product' },
      );

      // Matching (productAId, poolAId) MUST succeed
      const [unitA] = await db
        .insert(schema.productUnits)
        .values({
          productId: productAId,
          stockPoolId: poolAId,
          name: 'Kemasan 5 kg',
          unitSymbol: 'sak',
          deductionQty: '1.000',
          sellPrice: 70000,
          originalPrice: 75000,
          isDefaultWebUnit: true,
        })
        .returning();
      unitAId = unitA.id;
      expect(unitA.sellPrice).toBe(70000);
    });
  });

  describe('F. Product Units & Product Codes Partial Unique Indexes and Bounds', () => {
    it('enforces active code uniqueness, allows re-registering inactive codes, enforces single default web unit, and rejects invalid deduction/prices', async () => {
      // Second default web unit for same product MUST be rejected (SQLSTATE 23505)
      await expectPgError(
        db.insert(schema.productUnits).values({
          productId: productAId,
          stockPoolId: poolAId,
          name: 'Default Kedua',
          unitSymbol: 'pcs',
          deductionQty: '1.000',
          sellPrice: 71000,
          isDefaultWebUnit: true,
        }),
        { code: '23505', constraint: 'uq_product_units_default_web' },
      );

      // deduction_qty <= 0 rejected (SQLSTATE 23514)
      await expectPgError(
        db.insert(schema.productUnits).values({
          productId: productAId,
          stockPoolId: poolAId,
          name: 'Deduksi Nol',
          unitSymbol: 'pcs',
          deductionQty: '0.000',
          sellPrice: 70000,
        }),
        { code: '23514', constraint: 'chk_product_units_deduction_positive' },
      );

      // sell_price <= 0 rejected
      await expectPgError(
        db.insert(schema.productUnits).values({
          productId: productAId,
          stockPoolId: poolAId,
          name: 'Harga Nol',
          unitSymbol: 'pcs',
          deductionQty: '1.000',
          sellPrice: 0,
        }),
        { code: '23514', constraint: 'chk_product_units_sell_price_positive' },
      );

      // original_price <= sell_price rejected
      await expectPgError(
        db.insert(schema.productUnits).values({
          productId: productAId,
          stockPoolId: poolAId,
          name: 'Promo Invalid',
          unitSymbol: 'pcs',
          deductionQty: '1.000',
          sellPrice: 70000,
          originalPrice: 70000,
        }),
        { code: '23514', constraint: 'chk_product_units_original_price' },
      );

      // Insert active barcode
      const [code1] = await db
        .insert(schema.productCodes)
        .values({
          productUnitId: unitAId,
          code: '8991234567890',
          codeType: 'FACTORY_BARCODE',
          isActive: true,
          createdBy: ownerId,
        })
        .returning();

      // Duplicate active code MUST be rejected (SQLSTATE 23505)
      await expectPgError(
        db.insert(schema.productCodes).values({
          productUnitId: unitAId,
          code: '8991234567890',
          codeType: 'INTERNAL_QR',
          isActive: true,
          createdBy: ownerId,
        }),
        { code: '23505', constraint: 'uq_product_codes_active_code' },
      );

      // Deactivate old code -> re-registering same code as active MUST succeed
      await testPool.query(`UPDATE product_codes SET is_active = false WHERE id = $1`, [code1.id]);

      const [code2] = await db
        .insert(schema.productCodes)
        .values({
          productUnitId: unitAId,
          code: '8991234567890',
          codeType: 'FACTORY_BARCODE',
          isActive: true,
          createdBy: ownerId,
        })
        .returning();
      expect(code2.isActive).toBe(true);
    });
  });

  describe('G. Audit Logs & Price Histories (Relations & Append-Only Policy)', () => {
    it('inserts price_histories and audit_logs with valid FKs and blocks UPDATE/DELETE via append-only triggers', async () => {
      const [priceHistory] = await db
        .insert(schema.priceHistories)
        .values({
          productUnitId: unitAId,
          oldSellPrice: 68000,
          newSellPrice: 70000,
          reason: 'Kenaikan harga distributor',
          changedBy: ownerId,
        })
        .returning();

      const [audit] = await db
        .insert(schema.auditLogs)
        .values({
          actorId: ownerId,
          actorRole: 'OWNER',
          deviceId,
          action: 'PRICE_UPDATED',
          entityType: 'product_unit',
          entityId: unitAId,
          beforeData: { sellPrice: 68000 },
          afterData: { sellPrice: 70000 },
          metadata: { source: 'integration_test' },
        })
        .returning();

      // Invalid actor FK rejected (SQLSTATE 23503)
      await expectPgError(
        db.insert(schema.auditLogs).values({
          actorId: randomUUID(),
          action: 'INVALID_ACTOR',
          entityType: 'system',
        }),
        { code: '23503', constraint: 'audit_logs_actor_id_users_id_fk' },
      );

      // Append-only policy: UPDATE and DELETE blocked on both tables (SQLSTATE 55000)
      await expectPgError(
        testPool.query(`UPDATE price_histories SET new_sell_price = 99999 WHERE id = $1`, [
          priceHistory.id,
        ]),
        { code: '55000', messageMatch: /append-only/i },
      );
      await expectPgError(
        testPool.query(`DELETE FROM price_histories WHERE id = $1`, [priceHistory.id]),
        { code: '55000', messageMatch: /append-only/i },
      );

      await expectPgError(
        testPool.query(`UPDATE audit_logs SET action = 'TAMPERED' WHERE id = $1`, [audit.id]),
        { code: '55000', messageMatch: /append-only/i },
      );
      await expectPgError(
        testPool.query(`DELETE FROM audit_logs WHERE id = $1`, [audit.id]),
        { code: '55000', messageMatch: /append-only/i },
      );
    });
  });

  describe('A (continued). Rollback on Disposable Database', () => {
    it('rolls back all 11 Batch 1 tables cleanly on disposable database', async () => {
      await rollbackBatch1OnDisposableDb(disposableUrl);

      const remainingTables = await testPool.query<{ tablename: string }>(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
      );
      expect(remainingTables.rows).toHaveLength(0);

      // Re-apply migration cleanly after rollback
      await runMigrations(disposableUrl);
      const report = await checkBatch1Schema(disposableUrl);
      expect(report.missingTables).toEqual([]);
      expect(report.appliedMigrationsCount).toBe(3);
    });
  });
});
