import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  bootstrapInitialOwner,
  bootstrapInitialOwnerWithPool,
  OwnerAlreadyExistsError,
} from '../src/bootstrap/bootstrap-owner.service.js';
import { verifyPassword } from '../src/common/security/password.util.js';
import { runMigrations } from '../src/database/migrator.js';
import * as schema from '../src/database/schema/index.js';

function resolveBaseDatabaseUrl(): string {
  const apiEnvPath = resolve(import.meta.dirname, '../.env');
  if (existsSync(apiEnvPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(apiEnvPath);
  }
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('DATABASE_URL is required to run bootstrap-owner tests');
  }
  return url;
}

function withDatabaseName(baseUrl: string, databaseName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${databaseName}`;
  return parsed.toString();
}

describe('Tahap 5 — Initial Owner Bootstrap (Real PostgreSQL 16)', () => {
  const baseUrl = resolveBaseDatabaseUrl();
  const adminUrl = withDatabaseName(baseUrl, 'postgres');

  let adminPool: Pool;
  const createdDbs: string[] = [];

  async function createFreshDisposableDb(): Promise<{
    dbName: string;
    url: string;
    pool: Pool;
    db: NodePgDatabase<typeof schema>;
  }> {
    const dbName = `cahaya_maspul_boot_${randomBytes(4).toString('hex')}`;
    createdDbs.push(dbName);
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    const url = withDatabaseName(baseUrl, dbName);
    await runMigrations(url);
    const pool = new Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 5_000 });
    return { dbName, url, pool, db: drizzle(pool, { schema }) };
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

  it('creates first OWNER with Argon2id hash, lowercase username, singleton store_settings, and audit log without leaking password', async () => {
    const { url, pool, db } = await createFreshDisposableDb();
    const secretPass = 'OwnerBootstrapSecret#2026';

    try {
      // Reject uppercase username
      await expect(
        bootstrapInitialOwner(url, {
          username: 'OwnerUpper',
          fullName: 'Pemilik Toko',
          password: secretPass,
        }),
      ).rejects.toThrow(/lowercase/i);

      const result = await bootstrapInitialOwner(url, {
        username: 'owner_utama',
        fullName: 'Pemilik Cahaya Maspul',
        password: secretPass,
      });

      expect(result.username).toBe('owner_utama');
      expect(result.role).toBe('OWNER');
      expect(result.storeSettingsCreated).toBe(true);
      expect(JSON.stringify(result)).not.toContain(secretPass);

      const usersRows = await db.select().from(schema.users);
      expect(usersRows).toHaveLength(1);
      expect(usersRows[0].username).toBe('owner_utama');
      expect(usersRows[0].passwordHash).toMatch(/^\$argon2id\$/);
      expect(usersRows[0].pinHash).toBeNull();
      expect(await verifyPassword(usersRows[0].passwordHash, secretPass)).toBe(true);
      expect(await verifyPassword(usersRows[0].passwordHash, 'wrong-password')).toBe(false);

      const settingsRows = await db.select().from(schema.storeSettings);
      expect(settingsRows).toHaveLength(1);
      expect(settingsRows[0].singletonGuard).toBe(true);
      expect(settingsRows[0].maxActivePosDevices).toBe(5);
      expect(settingsRows[0].timezone).toBe('Asia/Makassar');
      expect(settingsRows[0].priceOverridePolicyMode).toBe('OWNER_PIN');
      expect(settingsRows[0].maxCashierDiscountPct).toBe('5.00');
      expect(settingsRows[0].maxCashierDiscountAmount).toBeNull();

      const audits = await db
        .select()
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.action, 'OWNER_BOOTSTRAPPED'));
      expect(audits).toHaveLength(1);
      expect(audits[0].actorId).toBe(result.ownerId);
      expect(JSON.stringify(audits[0])).not.toContain(secretPass);
      expect(JSON.stringify(audits[0])).not.toContain('$argon2id$');

      // Second bootstrap MUST fail without modifying existing OWNER
      await expect(
        bootstrapInitialOwner(url, {
          username: 'owner_kedua',
          fullName: 'Duplikat',
          password: 'AnotherPassword#2026',
        }),
      ).rejects.toThrow(OwnerAlreadyExistsError);

      const usersAfterSecond = await db.select().from(schema.users);
      expect(usersAfterSecond).toHaveLength(1);
      expect(usersAfterSecond[0].username).toBe('owner_utama');
    } finally {
      await pool.end();
    }
  });

  it('prevents duplicate OWNER under concurrent parallel bootstrap executions', async () => {
    const { pool, db } = await createFreshDisposableDb();

    try {
      const attempts = Array.from({ length: 5 }, (_, idx) =>
        bootstrapInitialOwnerWithPool(pool, {
          username: `owner_race_${idx}`,
          fullName: `Owner Race ${idx}`,
          password: `ConcurrentPass#${idx}2026`,
        }),
      );

      const settled = await Promise.allSettled(attempts);
      const fulfilled = settled.filter((r) => r.status === 'fulfilled');
      const rejected = settled.filter((r) => r.status === 'rejected');

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(4);
      for (const rej of rejected) {
        expect(rej.reason).toBeInstanceOf(OwnerAlreadyExistsError);
      }

      const owners = await db.select().from(schema.users).where(eq(schema.users.role, 'OWNER'));
      expect(owners).toHaveLength(1);

      const settings = await db.select().from(schema.storeSettings);
      expect(settings).toHaveLength(1);
    } finally {
      await pool.end();
    }
  });

  it('rolls back cleanly if transaction fails mid-way without leaving partial user or store_settings', async () => {
    const { pool, db } = await createFreshDisposableDb();

    try {
      await expect(
        bootstrapInitialOwnerWithPool(
          pool,
          {
            username: 'owner_rollback',
            fullName: 'Owner Rollback',
            password: 'RollbackPass#2026',
          },
          {
            beforeCommit: () => Promise.reject(new Error('SIMULATED_COMMIT_FAILURE')),
          },
        ),
      ).rejects.toThrow('SIMULATED_COMMIT_FAILURE');

      expect(await db.select().from(schema.users)).toHaveLength(0);
      expect(await db.select().from(schema.storeSettings)).toHaveLength(0);
      expect(await db.select().from(schema.auditLogs)).toHaveLength(0);
    } finally {
      await pool.end();
    }
  });

  it('preserves existing store_settings row if it already exists before owner bootstrap', async () => {
    const { pool, db } = await createFreshDisposableDb();

    try {
      await db.insert(schema.storeSettings).values({
        singletonGuard: true,
        storeName: 'Toko Cahaya Maspul Resmi',
        maxActivePosDevices: 5,
        timezone: 'Asia/Makassar',
        address: 'Kaliorang',
      });

      const result = await bootstrapInitialOwnerWithPool(pool, {
        username: 'owner_preserve',
        fullName: 'Pemilik',
        password: 'PreservePass#2026',
      });

      expect(result.storeSettingsCreated).toBe(false);
      const settings = await db.select().from(schema.storeSettings);
      expect(settings).toHaveLength(1);
      expect(settings[0].storeName).toBe('Toko Cahaya Maspul Resmi');
      expect(settings[0].address).toBe('Kaliorang');
    } finally {
      await pool.end();
    }
  });
});
