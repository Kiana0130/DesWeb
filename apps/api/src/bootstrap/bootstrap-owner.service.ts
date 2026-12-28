import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolClient } from 'pg';

import {
  assertValidPassword,
  assertValidUsername,
  hashPassword,
} from '../common/security/password.util.js';
import { sanitizeDatabaseError } from '../database/database.provider.js';
import * as schema from '../database/schema/index.js';

/**
 * Advisory lock key khusus transaksi bootstrap Owner pertama.
 * Aman dipakai meskipun tabel `users` dan `store_settings` masih kosong.
 */
const OWNER_BOOTSTRAP_ADVISORY_LOCK_KEY = 739_104_215;

export class OwnerAlreadyExistsError extends Error {
  constructor() {
    super('Akun OWNER sudah terdaftar. Bootstrap dibatalkan tanpa mengubah akun yang ada.');
    this.name = 'OwnerAlreadyExistsError';
  }
}

export interface BootstrapOwnerInput {
  username: string;
  fullName: string;
  password: string;
  storeName?: string;
}

export interface BootstrapOwnerResult {
  ownerId: string;
  username: string;
  fullName: string;
  role: 'OWNER';
  storeSettingsCreated: boolean;
}

export interface BootstrapOwnerHooks {
  /** Hook pengujian opsional untuk memverifikasi rollback transaksi atomik. */
  beforeCommit?: (client: PoolClient) => Promise<void>;
}

export async function bootstrapInitialOwnerWithPool(
  pool: Pool,
  input: BootstrapOwnerInput,
  hooks?: BootstrapOwnerHooks,
): Promise<BootstrapOwnerResult> {
  const username = assertValidUsername(input.username);
  const fullName = input.fullName.trim();
  if (fullName.length === 0 || fullName.length > 120) {
    throw new Error('Nama lengkap wajib diisi (maksimal 120 karakter).');
  }
  assertValidPassword(input.password);

  // Hash password di luar lock transaksi agar durasi lock singkat, tetap tidak pernah di-log.
  const passwordHash = await hashPassword(input.password);
  const storeName = (input.storeName ?? 'Cahaya Maspul').trim() || 'Cahaya Maspul';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [OWNER_BOOTSTRAP_ADVISORY_LOCK_KEY]);

    const txDb = drizzle(client, { schema });

    const existingOwner = await txDb
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.role, 'OWNER'))
      .limit(1);

    if (existingOwner.length > 0) {
      throw new OwnerAlreadyExistsError();
    }

    const [createdOwner] = await txDb
      .insert(schema.users)
      .values({
        username,
        fullName,
        passwordHash,
        pinHash: null, // OPEN-02 belum diputuskan
        role: 'OWNER',
        isActive: true,
      })
      .returning({
        id: schema.users.id,
        username: schema.users.username,
        fullName: schema.users.fullName,
      });

    if (!createdOwner) {
      throw new Error('Gagal membuat akun OWNER.');
    }

    const existingSettings = await txDb
      .select({ id: schema.storeSettings.id })
      .from(schema.storeSettings)
      .where(sql`${schema.storeSettings.singletonGuard} = true`)
      .limit(1);

    let storeSettingsCreated = false;
    if (existingSettings.length === 0) {
      await txDb.insert(schema.storeSettings).values({
        singletonGuard: true,
        storeName,
        maxActivePosDevices: 5,
        timezone: 'Asia/Makassar',
        priceOverridePolicyMode: 'OWNER_PIN', // OPEN-02 DECIDED
        maxCashierDiscountPct: '5.00', // OPEN-03 DECIDED
        maxCashierDiscountAmount: null, // opsional
        updatedBy: createdOwner.id,
      });
      storeSettingsCreated = true;
    }

    await txDb.insert(schema.auditLogs).values({
      actorId: createdOwner.id,
      actorRole: 'OWNER',
      deviceId: null,
      action: 'OWNER_BOOTSTRAPPED',
      entityType: 'user',
      entityId: createdOwner.id,
      beforeData: null,
      afterData: {
        username: createdOwner.username,
        fullName: createdOwner.fullName,
        role: 'OWNER',
        storeSettingsCreated,
      },
      metadata: {
        source: 'bootstrap:owner',
      },
    });

    if (hooks?.beforeCommit) {
      await hooks.beforeCommit(client);
    }

    await client.query('COMMIT');

    return {
      ownerId: createdOwner.id,
      username: createdOwner.username,
      fullName: createdOwner.fullName,
      role: 'OWNER',
      storeSettingsCreated,
    };
  } catch (error: unknown) {
    await client.query('ROLLBACK');
    if (error instanceof OwnerAlreadyExistsError) {
      throw error;
    }
    if (error instanceof Error && error.message.startsWith('SIMULATED_')) {
      throw error;
    }
    if (error && typeof error === 'object' && 'code' in error) {
      // eslint-disable-next-line preserve-caught-error -- sanitize pg error to avoid credential leakage
      throw new Error(`Bootstrap OWNER gagal: ${sanitizeDatabaseError(error)}`);
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function bootstrapInitialOwner(
  connectionString: string,
  input: BootstrapOwnerInput,
  hooks?: BootstrapOwnerHooks,
): Promise<BootstrapOwnerResult> {
  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 5_000,
  });

  try {
    return await bootstrapInitialOwnerWithPool(pool, input, hooks);
  } finally {
    await pool.end();
  }
}
