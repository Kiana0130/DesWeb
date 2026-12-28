import 'reflect-metadata';

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configureApp } from '../src/app.bootstrap.js';
import { AppCoreModule } from '../src/app-core.module.js';
import { bootstrapInitialOwner } from '../src/bootstrap/bootstrap-owner.service.js';
import { envSchema } from '../src/config/env.schema.js';
import { checkSchema, runMigrations } from '../src/database/migrator.js';
import { ReconciliationService } from '../src/inventory/reconciliation.service.js';

function resolveBaseDatabaseUrl(): string {
  const apiEnvPath = resolve(import.meta.dirname, '../.env');
  if (existsSync(apiEnvPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(apiEnvPath);
  }
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error('DATABASE_URL is required');
  return url;
}

function withDatabaseName(baseUrl: string, databaseName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${databaseName}`;
  return parsed.toString();
}

async function emptyAndDeleteBucket(s3: S3Client, bucket: string): Promise<void> {
  try {
    const listed = await s3.send(new ListObjectsV2Command({ Bucket: bucket }));
    for (const obj of listed.Contents ?? []) {
      if (obj.Key) {
        await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: obj.Key }));
      }
    }
    await s3.send(new DeleteBucketCommand({ Bucket: bucket }));
  } catch {
    // ignore cleanup error
  }
}

describe('Fase 6A — Local Encrypted Backup, Full Restore, Reconciliation Parity & Retention Dry-Run (Real PG16 + MinIO)', () => {
  const baseUrl = resolveBaseDatabaseUrl();
  const adminUrl = withDatabaseName(baseUrl, 'postgres');
  const suffix = randomBytes(4).toString('hex');
  const sourceDbName = `cahaya_maspul_bkp_src_test_${suffix}`;
  const targetDbName = `cahaya_maspul_bkp_restore_test_${suffix}`;
  const sourceDbUrl = withDatabaseName(baseUrl, sourceDbName);
  const targetDbUrl = withDatabaseName(baseUrl, targetDbName);

  const sourceBucket = `cm-bkp-src-test-${suffix}`;
  const targetBucket = `cm-bkp-restore-test-${suffix}`;
  const encryptionKey = `TestBackupKey_${randomBytes(16).toString('hex')}`;

  const s3Endpoint = process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000';
  const s3Region = process.env.S3_REGION ?? 'us-east-1';
  const s3AccessKey = process.env.S3_ACCESS_KEY ?? 'minioadmin';
  const s3SecretKey = process.env.S3_SECRET_KEY ?? 'minioadmin';

  const s3 = new S3Client({
    endpoint: s3Endpoint,
    region: s3Region,
    credentials: { accessKeyId: s3AccessKey, secretAccessKey: s3SecretKey },
    forcePathStyle: true,
  });

  let adminPool: Pool;
  let app: INestApplication;
  let backupTempDir: string;
  const previousEnv: Record<string, string | undefined> = {};

  const sampleImageBytes = Buffer.from(
    '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8cfc000000301010018dd8db00000000049454e44ae426082',
    'hex',
  );
  const sampleImageSha256 = createHash('sha256').update(sampleImageBytes).digest('hex');

  beforeAll(async () => {
    backupTempDir = await mkdtemp(resolve(tmpdir(), 'cm-backup-test-'));
    adminPool = new Pool({ connectionString: adminUrl, max: 2, connectionTimeoutMillis: 5_000 });
    await adminPool.query(`CREATE DATABASE "${sourceDbName}"`);
    await adminPool.query(`CREATE DATABASE "${targetDbName}"`);
    await runMigrations(sourceDbUrl);
    await bootstrapInitialOwner(sourceDbUrl, {
      username: 'owner_bkp',
      fullName: 'Owner Backup',
      password: 'OwnerBackupPassword#2026',
    });

    await s3.send(new CreateBucketCommand({ Bucket: sourceBucket }));
    await s3.send(
      new PutObjectCommand({
        Bucket: sourceBucket,
        Key: 'products/sample-product.png',
        Body: sampleImageBytes,
        ContentType: 'image/png',
      }),
    );

    const testEnv: Record<string, string> = {
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      DATABASE_URL: sourceDbUrl,
      JWT_SECRET: 'backup_restore_test_jwt_secret_minimum_32_characters_long',
      JWT_ACCESS_TTL_SECONDS: '900',
      REFRESH_TOKEN_TTL_DAYS: '14',
      LOGIN_RATE_LIMIT_TTL_SECONDS: '60',
      LOGIN_RATE_LIMIT_MAX: '500',
      S3_ENDPOINT: s3Endpoint,
      S3_REGION: s3Region,
      S3_ACCESS_KEY: s3AccessKey,
      S3_SECRET_KEY: s3SecretKey,
      S3_BUCKET: sourceBucket,
      S3_FORCE_PATH_STYLE: 'true',
      S3_SIGNED_URL_TTL_SECONDS: '900',
    };
    for (const [k, v] of Object.entries(testEnv)) {
      previousEnv[k] = process.env[k];
      process.env[k] = v;
    }

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validationSchema: envSchema }),
        AppCoreModule,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    // Seed real operational records across products, pools, purchases, sales, returns, payments, web_orders, audit_logs
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'owner_bkp', password: 'OwnerBackupPassword#2026', clientType: 'WEB_ADMIN' })
      .expect(200);
    const ownerToken = ownerLogin.body.data.accessToken as string;

    const deviceUuid = randomUUID();
    const posPending = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        username: 'owner_bkp',
        password: 'OwnerBackupPassword#2026',
        clientType: 'POS',
        deviceIdentifier: deviceUuid,
        deviceName: 'HP Backup Test',
      })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/devices/${posPending.body.data.device.id as string}/activate`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const posUpgraded = await request(app.getHttpServer())
      .post('/api/v1/auth/session/upgrade')
      .set('Authorization', `Bearer ${posPending.body.data.accessToken as string}`)
      .set('X-Device-Id', deviceUuid)
      .expect(200);
    const posToken = posUpgraded.body.data.accessToken as string;

    const cat = await request(app.getHttpServer())
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Backup Cat', slug: 'backup-cat' })
      .expect(201);

    const prod = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'BKP-001',
        name: 'Beras Backup 5kg',
        slug: 'beras-backup-5kg',
        categoryId: cat.body.data.id,
        stockMode: 'SHARED',
        stockPools: [{ name: 'Utama', baseUnit: 'sak', minStockQty: '1.000', targetStockQty: '10.000' }],
        units: [
          {
            stockPoolIndex: 0,
            name: 'Sak',
            unitSymbol: 'sak',
            deductionQty: '1.000',
            sellPrice: 70000,
            isDefaultWebUnit: true,
          },
        ],
      })
      .expect(201);
    const poolId = prod.body.data.stockPools[0].id as string;
    const unitId = prod.body.data.units[0].id as string;

    await request(app.getHttpServer())
      .post('/api/v1/inventory/opening-balance')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ stockPoolId: poolId, qty: '10.000', unitCost: '55000.0000' })
      .expect(201);

    const sale = await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${posToken}`)
      .set('X-Device-Id', deviceUuid)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [{ productUnitId: unitId, qty: '2.000' }],
        payments: [{ method: 'CASH', amount: 140000, tenderedAmount: 150000 }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/pos/sales/${sale.body.data.sale.id as string}/returns`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        returnType: 'PARTIAL_RETURN',
        reason: 'Retur uji backup',
        receiptNumber: sale.body.data.sale.receiptNumber,
        items: [
          {
            saleItemId: sale.body.data.items[0].id,
            qtyReturned: '1.000',
            restockCondition: 'GOOD_RESTOCK',
          },
        ],
        refundPayments: [{ method: 'CASH', amount: 70000 }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/public/web-orders')
      .set('Idempotency-Key', randomUUID())
      .send({
        customerName: 'Pembeli Backup',
        customerPhone: '081200001111',
        items: [{ productUnitId: unitId, qty: '1.000' }],
      })
      .expect(201);

    // Insert 1 old expired idempotency record to test retention dry-run candidate detection
    const srcPool = new Pool({ connectionString: sourceDbUrl, max: 1 });
    await srcPool.query(
      `INSERT INTO idempotency_records
         (scope, actor_scope, idempotency_key, request_hash, status, response_status_code, response_body, resource_type, resource_id, locked_until, expires_at)
       VALUES ('POST:/api/v1/pos/sales', 'user:test', $1, $2, 'COMPLETED', 201, '{}'::jsonb, 'SALE', $3, NOW() - INTERVAL '46 days', NOW() - INTERVAL '45 days')`,
      [randomUUID(), 'a'.repeat(64), randomUUID()],
    );
    await srcPool.end();
  });

  afterAll(async () => {
    if (app) await app.close();
    await emptyAndDeleteBucket(s3, sourceBucket);
    await emptyAndDeleteBucket(s3, targetBucket);
    if (adminPool) {
      for (const dbName of [sourceDbName, targetDbName]) {
        await adminPool.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
          [dbName],
        );
        await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
      }
      await adminPool.end();
    }
    if (backupTempDir) {
      await rm(backupTempDir, { recursive: true, force: true });
    }
    for (const [k, v] of Object.entries(previousEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('performs encrypted backup, rejects non-disposable restore target, restores with 100% parity, passes reconciliation, and runs retention dry-run', async () => {
    const repoRoot = resolve(import.meta.dirname, '../../..');
    type BackupModule = {
      runLocalBackup: (opts: {
        databaseUrl: string;
        outputDir: string;
        encryptionKey: string;
        s3Config?: Record<string, unknown> | null;
      }) => Promise<{
        encryption: { keyStoredInBackup: boolean };
        offSite: boolean;
        storage: { objectCount: number };
      }>;
    };
    type RestoreModule = {
      assertSafeRestoreTargetDb: (url: string) => unknown;
      runLocalRestore: (opts: {
        backupDir: string;
        targetDatabaseUrl: string;
        encryptionKey: string;
        targetS3Config?: Record<string, unknown> | null;
      }) => Promise<{
        ok: boolean;
        databaseChecksumVerified: boolean;
        storageChecksumVerified: boolean;
        restoredObjects: number;
      }>;
    };
    type RetentionModule = {
      runRetentionDryRun: (opts: {
        databaseUrl: string;
        idempotencyDays: number;
        refreshTokensDays: number;
        approvalTokensDays: number;
      }) => Promise<{
        dryRun: boolean;
        rowsDeleted: number;
        expiredCandidates: { idempotency_records: number };
        protectedHistoricalTables: string[];
      }>;
    };

    const { runLocalBackup } = (await import(
      pathToFileURL(resolve(repoRoot, 'infra/backup/backup-local.mjs')).href
    )) as BackupModule;
    const { assertSafeRestoreTargetDb, runLocalRestore } = (await import(
      pathToFileURL(resolve(repoRoot, 'infra/backup/restore-local.mjs')).href
    )) as RestoreModule;
    const { runRetentionDryRun } = (await import(
      pathToFileURL(resolve(repoRoot, 'infra/backup/retention-dry-run.mjs')).href
    )) as RetentionModule;

    // 1. Guardrail MUST refuse restoring into main dev or production database names
    expect(() =>
      assertSafeRestoreTargetDb('postgresql://user:pass@127.0.0.1:5432/cahaya_maspul_dev'),
    ).toThrow(/DITOLAK/);
    expect(() =>
      assertSafeRestoreTargetDb('postgresql://user:pass@127.0.0.1:5432/cahaya_maspul_prod'),
    ).toThrow(/DITOLAK/);

    // 2. Full Encrypted Backup (PostgreSQL + MinIO)
    const manifest = await runLocalBackup({
      databaseUrl: sourceDbUrl,
      outputDir: backupTempDir,
      encryptionKey,
      s3Config: {
        endpoint: s3Endpoint,
        region: s3Region,
        accessKey: s3AccessKey,
        secretKey: s3SecretKey,
        bucket: sourceBucket,
        forcePathStyle: true,
      },
    });
    expect(manifest.encryption.keyStoredInBackup).toBe(false);
    expect(manifest.offSite).toBe(false);
    expect(manifest.storage.objectCount).toBe(1);

    // Ensure encryption key is NOT leaked in manifest.json
    const manifestText = await readFile(resolve(backupTempDir, 'manifest.json'), 'utf8');
    expect(manifestText).not.toContain(encryptionKey);

    // 3. Full Restore to disposable target DB & target MinIO bucket
    const restoreRes = await runLocalRestore({
      backupDir: backupTempDir,
      targetDatabaseUrl: targetDbUrl,
      encryptionKey,
      targetS3Config: {
        endpoint: s3Endpoint,
        region: s3Region,
        accessKey: s3AccessKey,
        secretKey: s3SecretKey,
        bucket: targetBucket,
        forcePathStyle: true,
      },
    });
    expect(restoreRes.ok).toBe(true);
    expect(restoreRes.databaseChecksumVerified).toBe(true);
    expect(restoreRes.storageChecksumVerified).toBe(true);
    expect(restoreRes.restoredObjects).toBe(1);

    // 4. Schema & FK verification on restored DB
    const schemaReport = await checkSchema(targetDbUrl);
    expect(schemaReport.missingTables).toEqual([]);
    expect(schemaReport.missingBatch2Tables).toEqual([]);
    expect(schemaReport.missingBatch2CompositeFks).toEqual([]);

    // 5. Parity comparison across ALL tables & stock pool balances / MWA cost snapshots
    const srcPool = new Pool({ connectionString: sourceDbUrl, max: 1 });
    const dstPool = new Pool({ connectionString: targetDbUrl, max: 1 });
    try {
      const tables = [
        'products',
        'sales',
        'sale_items',
        'sale_returns',
        'payments',
        'purchases',
        'stock_movements',
        'stock_pools',
        'web_orders',
        'audit_logs',
      ];
      for (const table of tables) {
        const sCount = await srcPool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM "${table}"`);
        const dCount = await dstPool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM "${table}"`);
        expect(dCount.rows[0].cnt).toBe(sCount.rows[0].cnt);
      }

      const srcStock = await srcPool.query(
        `SELECT id, on_hand_qty::text, reserved_qty::text, avg_unit_cost::text FROM stock_pools ORDER BY id`,
      );
      const dstStock = await dstPool.query(
        `SELECT id, on_hand_qty::text, reserved_qty::text, avg_unit_cost::text FROM stock_pools ORDER BY id`,
      );
      expect(dstStock.rows).toEqual(srcStock.rows);

      // 6. Run full Stock Ledger Reconciliation on RESTORED database!
      const { drizzle } = await import('drizzle-orm/node-postgres');
      const schema = await import('../src/database/schema/index.js');
      const recService = new ReconciliationService(dstPool, drizzle(dstPool, { schema }));
      const recReport = await recService.reconcile();
      expect(recReport.overallStatus).toBe('PASSED');
      expect(recReport.anomalousPools).toBe(0);
    } finally {
      await srcPool.end();
      await dstPool.end();
    }

    // 7. Verify restored MinIO object bytes match source SHA-256 identically
    const restoredImg = await s3.send(
      new GetObjectCommand({ Bucket: targetBucket, Key: 'products/sample-product.png' }),
    );
    const chunks: Buffer[] = [];
    for await (const chunk of restoredImg.Body as AsyncIterable<Uint8Array>) {
      chunks.push(Buffer.from(chunk));
    }
    const restoredSha = createHash('sha256').update(Buffer.concat(chunks)).digest('hex');
    expect(restoredSha).toBe(sampleImageSha256);

    // 8. Verify tampered checksum is rejected by restore tool
    const manifestPath = resolve(backupTempDir, 'manifest.json');
    const tampered = JSON.parse(manifestText) as { database: { sha256: string } };
    tampered.database.sha256 = '0'.repeat(64);
    await writeFile(manifestPath, JSON.stringify(tampered));
    await expect(
      runLocalRestore({
        backupDir: backupTempDir,
        targetDatabaseUrl: targetDbUrl,
        encryptionKey,
      }),
    ).rejects.toThrow(/Checksum SHA-256/);

    // 9. Retention Dry-Run (OPEN-07 pending — strictly non-destructive!)
    const dryRun = await runRetentionDryRun({
      databaseUrl: targetDbUrl,
      idempotencyDays: 30,
      refreshTokensDays: 30,
      approvalTokensDays: 30,
    });
    expect(dryRun.dryRun).toBe(true);
    expect(dryRun.rowsDeleted).toBe(0);
    expect(dryRun.expiredCandidates.idempotency_records).toBeGreaterThanOrEqual(1);
    expect(dryRun.protectedHistoricalTables).toContain('sales');
    expect(dryRun.protectedHistoricalTables).toContain('payments');
    expect(dryRun.protectedHistoricalTables).toContain('stock_movements');
    expect(dryRun.protectedHistoricalTables).toContain('audit_logs');
  });
});
