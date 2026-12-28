import 'reflect-metadata';

import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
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
import { runMigrations } from '../src/database/migrator.js';
import { IdempotencyService } from '../src/idempotency/idempotency.service.js';

function resolveBaseDatabaseUrl(): string {
  const apiEnvPath = resolve(import.meta.dirname, '../.env');
  if (existsSync(apiEnvPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(apiEnvPath);
  }
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('DATABASE_URL is required');
  }
  return url;
}

function withDatabaseName(baseUrl: string, databaseName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${databaseName}`;
  return parsed.toString();
}

describe('Tahap B, C & D — Two-Phase Idempotency, Inventory Engine, MWA, Purchases & Reconciliation (Real PG16)', () => {
  const baseUrl = resolveBaseDatabaseUrl();
  const adminUrl = withDatabaseName(baseUrl, 'postgres');
  const disposableDbName = `cahaya_maspul_inv_test_${randomBytes(4).toString('hex')}`;
  const disposableUrl = withDatabaseName(baseUrl, disposableDbName);

  const ownerPassword = 'OwnerInvPassword#2026';

  let adminPool: Pool;
  let dbPool: Pool;
  let app: INestApplication;
  let ownerToken: string;

  let catId: string;
  let prodSeparateId: string;
  let poolKartonId: string;
  let poolEceranId: string;
  let poolEmptyId: string;

  const previousEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: adminUrl, max: 2, connectionTimeoutMillis: 5_000 });
    await adminPool.query(`CREATE DATABASE "${disposableDbName}"`);
    await runMigrations(disposableUrl);

    await bootstrapInitialOwner(disposableUrl, {
      username: 'owner_inv',
      fullName: 'Owner Inventaris',
      password: ownerPassword,
    });

    const testEnv: Record<string, string> = {
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      DATABASE_URL: disposableUrl,
      JWT_SECRET: 'inventory_test_jwt_secret_minimum_32_characters_long',
      JWT_ACCESS_TTL_SECONDS: '900',
      REFRESH_TOKEN_TTL_DAYS: '14',
      LOGIN_RATE_LIMIT_TTL_SECONDS: '60',
      LOGIN_RATE_LIMIT_MAX: '200',
      S3_ENDPOINT: 'http://127.0.0.1:9000',
      S3_REGION: 'us-east-1',
      S3_ACCESS_KEY: 'test_key',
      S3_SECRET_KEY: 'test_secret',
      S3_BUCKET: 'cahaya-maspul-test-media',
      S3_FORCE_PATH_STYLE: 'true',
      S3_SIGNED_URL_TTL_SECONDS: '900',
    };

    for (const [k, v] of Object.entries(testEnv)) {
      previousEnv[k] = process.env[k];
      process.env[k] = v;
    }

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          validationSchema: envSchema,
        }),
        AppCoreModule,
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    dbPool = new Pool({ connectionString: disposableUrl, max: 5, connectionTimeoutMillis: 5_000 });

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'owner_inv', password: ownerPassword, clientType: 'WEB_ADMIN' })
      .expect(200);
    ownerToken = loginRes.body.data.accessToken as string;

    // Seed category & products
    const catRes = await request(app.getHttpServer())
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Sembako', slug: 'sembako' })
      .expect(201);
    catId = catRes.body.data.id as string;

    const prodRes = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'MI-SEP-01',
        name: 'Mi Instan',
        slug: 'mi-instan',
        categoryId: catId,
        stockMode: 'SEPARATE',
        stockPools: [
          { name: 'Stok Karton', baseUnit: 'dus', minStockQty: '2.000', targetStockQty: '10.000' },
          { name: 'Stok Eceran', baseUnit: 'bks', minStockQty: '20.000', targetStockQty: '100.000' },
        ],
        units: [
          { stockPoolIndex: 0, name: 'Karton 40', unitSymbol: 'dus', deductionQty: '1.000', sellPrice: 120000 },
          { stockPoolIndex: 1, name: 'Bungkus', unitSymbol: 'bks', deductionQty: '1.000', sellPrice: 3500, isDefaultWebUnit: true },
        ],
      })
      .expect(201);
    prodSeparateId = prodRes.body.data.id as string;
    poolKartonId = prodRes.body.data.stockPools[0].id as string;
    poolEceranId = prodRes.body.data.stockPools[1].id as string;

    const emptyProdRes = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'EMPTY-01',
        name: 'Produk Baru Kosong',
        slug: 'produk-baru-kosong',
        categoryId: catId,
        stockMode: 'SHARED',
        stockPools: [{ name: 'Stok Utama', baseUnit: 'pcs', minStockQty: '5.000', targetStockQty: '20.000' }],
        units: [{ stockPoolIndex: 0, name: 'Pcs', unitSymbol: 'pcs', deductionQty: '1.000', sellPrice: 5000 }],
      })
      .expect(201);
    poolEmptyId = emptyProdRes.body.data.stockPools[0].id as string;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (dbPool) await dbPool.end();
    if (adminPool) {
      await adminPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [disposableDbName],
      );
      await adminPool.query(`DROP DATABASE IF EXISTS "${disposableDbName}"`);
      await adminPool.end();
    }
    for (const [k, v] of Object.entries(previousEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('handles opening-balance with two-phase idempotency (replay, payload conflict, parallel in-progress, stale lease recovery)', async () => {
    const key1 = randomUUID();

    // Missing Idempotency-Key rejected 400
    await request(app.getHttpServer())
      .post('/api/v1/inventory/opening-balance')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ stockPoolId: poolKartonId, qty: '4.000', unitCost: '100000.0000' })
      .expect(400);

    // Opening balance succeeds (4 dus @ Rp 100,000)
    const first = await request(app.getHttpServer())
      .post('/api/v1/inventory/opening-balance')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', key1)
      .send({ stockPoolId: poolKartonId, qty: '4.000', unitCost: '100000.0000' })
      .expect(201);
    expect(first.headers['x-idempotent-replayed']).toBeUndefined();
    expect(first.body.data).toMatchObject({
      onHandQty: '4.000',
      avgUnitCost: '100000.0000',
      poolSeq: 1,
    });

    // Identical retry replays cached response with X-Idempotent-Replayed: true and does NOT duplicate movement
    const replay = await request(app.getHttpServer())
      .post('/api/v1/inventory/opening-balance')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', key1)
      .send({ stockPoolId: poolKartonId, qty: '4.000', unitCost: '100000.0000' })
      .expect(201);
    expect(replay.headers['x-idempotent-replayed']).toBe('true');
    expect(replay.body.data.movementId).toBe(first.body.data.movementId);

    // Same key with different payload -> 409 IDEMPOTENCY_KEY_CONFLICT
    const conflict = await request(app.getHttpServer())
      .post('/api/v1/inventory/opening-balance')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', key1)
      .send({ stockPoolId: poolKartonId, qty: '5.000', unitCost: '100000.0000' })
      .expect(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_KEY_CONFLICT');

    // Verify server-side scope & actor_scope stored in idempotency_records
    const recRes = await dbPool.query<{ scope: string; actor_scope: string; status: string }>(
      `SELECT scope, actor_scope, status FROM idempotency_records WHERE idempotency_key = $1`,
      [key1],
    );
    expect(recRes.rows[0].scope).toBe('POST:/api/v1/inventory/opening-balance');
    expect(recRes.rows[0].actor_scope).toMatch(/^user:[0-9a-f-]+$/);
    expect(recRes.rows[0].status).toBe('COMPLETED');

    // Test parallel IN_PROGRESS & stale lease recovery directly via IdempotencyService
    const idemp = app.get(IdempotencyService);
    const parallelKey = randomUUID();
    let releaseFirst!: () => void;
    const gate = new Promise<void>((r) => {
      releaseFirst = r;
    });

    const p1 = idemp.execute({
      idempotencyKey: parallelKey,
      scope: 'TEST:/parallel',
      actorScope: 'user:test-actor',
      hashInput: { x: 1 },
      run: async () => {
        await gate;
        return { statusCode: 200, resourceType: 'STOCK_ADJUSTMENT', resourceId: randomUUID(), responseBody: { ok: 1 } };
      },
    });
    await new Promise((r) => setTimeout(r, 80));

    await expect(
      idemp.execute({
        idempotencyKey: parallelKey,
        scope: 'TEST:/parallel',
        actorScope: 'user:test-actor',
        hashInput: { x: 1 },
        run: () =>
          Promise.resolve({
            statusCode: 200,
            resourceType: 'STOCK_ADJUSTMENT',
            resourceId: randomUUID(),
            responseBody: { ok: 2 },
          }),
      }),
    ).rejects.toMatchObject({ response: { code: 'IDEMPOTENCY_IN_PROGRESS' } });

    releaseFirst();
    const res1 = await p1;
    expect(res1.replayed).toBe(false);

    // Stale lease recovery: insert expired PROCESSING claim and verify takeover completes cleanly
    const staleKey = randomUUID();
    await dbPool.query(
      `INSERT INTO idempotency_records (scope, actor_scope, idempotency_key, request_hash, status, locked_until, expires_at)
       VALUES ('TEST:/stale', 'user:test-actor', $1, encode(sha256('{"z":9}'::bytea), 'hex'), 'PROCESSING', NOW() - INTERVAL '5 seconds', NOW() + INTERVAL '1 day')`,
      [staleKey],
    );
    const recovered = await idemp.execute({
      idempotencyKey: staleKey,
      scope: 'TEST:/stale',
      actorScope: 'user:test-actor',
      hashInput: { z: 9 },
      run: () =>
        Promise.resolve({
          statusCode: 201,
          resourceType: 'STOCK_ADJUSTMENT',
          resourceId: randomUUID(),
          responseBody: { recovered: true },
        }),
    });
    expect(recovered.replayed).toBe(false);
    expect(recovered.body).toEqual({ recovered: true });
  });

  it('calculates MWA accurately across repeated purchases, prevents double-receive, handles concurrent receives and package breaks', async () => {
    // Purchase 1: +6 dus @ Rp 110,000 => ((4*100000) + (6*110000)) / 10 = 106,000.0000
    const po1 = await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        supplierName: 'Distributor A',
        items: [
          {
            productId: prodSeparateId,
            stockPoolId: poolKartonId,
            purchaseUnitLabel: 'Karton 40',
            qtyReceived: '6.000',
            baseQtyAdded: '6.000',
            lineTotalCost: 660000,
          },
        ],
      })
      .expect(201);
    const po1Id = po1.body.data.id as string;

    const po2 = await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        supplierName: 'Distributor B',
        items: [
          {
            productId: prodSeparateId,
            stockPoolId: poolKartonId,
            purchaseUnitLabel: 'Karton 40',
            qtyReceived: '10.000',
            baseQtyAdded: '10.000',
            lineTotalCost: 1140000, // 114,000 per dus
          },
        ],
      })
      .expect(201);
    const po2Id = po2.body.data.id as string;

    // Concurrent receive of PO1 and PO2 on the SAME poolKartonId!
    // Total stock must become 4 + 6 + 10 = 20.000 dus
    // Total cost = 400,000 + 660,000 + 1,140,000 = 2,200,000 => exact MWA = 110,000.0000 regardless of lock order!
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/purchases/${po1Id}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('Idempotency-Key', randomUUID()),
      request(app.getHttpServer())
        .post(`/api/v1/purchases/${po2Id}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('Idempotency-Key', randomUUID()),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    // Double receive with a NEW key rejected 409 INVALID_STATUS_TRANSITION
    const dupRecv = await request(app.getHttpServer())
      .post(`/api/v1/purchases/${po1Id}/receive`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .expect(409);
    expect(dupRecv.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    const kartonCheck = await dbPool.query<{ on_hand_qty: string; avg_unit_cost: string; last_movement_seq: string }>(
      `SELECT on_hand_qty::text, avg_unit_cost::text, last_movement_seq::text FROM stock_pools WHERE id = $1`,
      [poolKartonId],
    );
    expect(kartonCheck.rows[0]).toEqual({
      on_hand_qty: '20.000',
      avg_unit_cost: '110000.0000',
      last_movement_seq: '3',
    });

    // Package breaks: run 2 concurrent package breaks of 1 dus -> 40 bks each (transfer cost = 110,000 / 40 = 2,750.0000)
    const [pb1, pb2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/inventory/package-breaks')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('Idempotency-Key', randomUUID())
        .send({
          sourcePoolId: poolKartonId,
          targetPoolId: poolEceranId,
          sourceQtyDeducted: '1.000',
          conversionFactor: '40.000',
          note: 'Pecah 1 dus',
        }),
      request(app.getHttpServer())
        .post('/api/v1/inventory/package-breaks')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('Idempotency-Key', randomUUID())
        .send({
          sourcePoolId: poolKartonId,
          targetPoolId: poolEceranId,
          sourceQtyDeducted: '1.000',
          conversionFactor: '40.000',
          note: 'Pecah 1 dus paralel',
        }),
    ]);
    expect(pb1.status).toBe(201);
    expect(pb2.status).toBe(201);

    const poolsAfterPb = await dbPool.query<{ id: string; on_hand_qty: string; avg_unit_cost: string }>(
      `SELECT id, on_hand_qty::text, avg_unit_cost::text FROM stock_pools WHERE id = ANY($1::uuid[])`,
      [[poolKartonId, poolEceranId]],
    );
    const mapAfter = new Map(poolsAfterPb.rows.map((r) => [r.id, r]));
    expect(mapAfter.get(poolKartonId)).toMatchObject({ on_hand_qty: '18.000', avg_unit_cost: '110000.0000' });
    expect(mapAfter.get(poolEceranId)).toMatchObject({ on_hand_qty: '80.000', avg_unit_cost: '2750.0000' });

    // Adjustment OUT beyond on_hand rejected 409 INSUFFICIENT_STOCK
    const overAdj = await request(app.getHttpServer())
      .post('/api/v1/inventory/adjustments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        stockPoolId: poolKartonId,
        direction: 'OUT',
        qty: '999.000',
        reason: 'Over adjust',
      })
      .expect(409);
    expect(overAdj.body.error.code).toBe('INSUFFICIENT_STOCK');

    // Valid Adjustment OUT of 2 bks on eceran -> 78.000, avg cost unchanged 2750.0000
    const validAdj = await request(app.getHttpServer())
      .post('/api/v1/inventory/adjustments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        stockPoolId: poolEceranId,
        direction: 'OUT',
        qty: '2.000',
        reason: 'Kemasan sobek',
      })
      .expect(201);
    expect(validAdj.body.data).toMatchObject({ onHandQty: '78.000', avgUnitCost: '2750.0000' });

    // Low-stock & shopping list checks: poolEmptyId (0 <= 5, target 20 -> suggested 20.000), poolEceranId (78 < 100 -> suggested 22.000)
    const lowStockRes = await request(app.getHttpServer())
      .get('/api/v1/inventory/low-stock')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const lowIds = (lowStockRes.body.data as Array<{ id: string }>).map((p) => p.id);
    expect(lowIds).toContain(poolEmptyId);
    expect(lowIds).not.toContain(poolEceranId);

    const shopRes = await request(app.getHttpServer())
      .get('/api/v1/inventory/shopping-list')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const shopMap = new Map(
      (shopRes.body.data as Array<{ stockPoolId: string; suggestedBuyQty: string }>).map((i) => [
        i.stockPoolId,
        i.suggestedBuyQty,
      ]),
    );
    expect(shopMap.get(poolEmptyId)).toBe('20.000');
    expect(shopMap.get(poolEceranId)).toBe('22.000');
  });

  it('reconciles healthy & new empty pools and accurately detects sequence gaps, balance mismatches, MWA chain breaks, and web reservation mismatches without modifying balances', async () => {
    // 1. Healthy run: 2 HEALTHY pools + 1 NEW_EMPTY pool -> PASSED
    const cleanRec = await request(app.getHttpServer())
      .post('/api/v1/inventory/reconcile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(200);

    expect(cleanRec.body.data.overallStatus).toBe('PASSED');
    expect(cleanRec.body.data.healthyPools).toBe(2);
    expect(cleanRec.body.data.newEmptyPools).toBe(1);
    expect(cleanRec.body.data.anomalousPools).toBe(0);

    // 2. Simulate anomalies on a disposable clone pool (temporarily disabling trigger ONLY to inject corrupted test ledger)
    const anomProd = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'ANOM-01',
        name: 'Produk Anomali',
        slug: 'produk-anomali',
        categoryId: catId,
        stockMode: 'SHARED',
        stockPools: [{ name: 'Anom Pool', baseUnit: 'pcs' }],
        units: [{ stockPoolIndex: 0, name: 'Pcs', unitSymbol: 'pcs', deductionQty: '1.000', sellPrice: 5000 }],
      })
      .expect(201);
    const anomPoolId = anomProd.body.data.stockPools[0].id as string;

    await request(app.getHttpServer())
      .post('/api/v1/inventory/opening-balance')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ stockPoolId: anomPoolId, qty: '10.000', unitCost: '1000.0000' })
      .expect(201);

    // Inject: (a) sequence gap pool_seq = 3 (missing 2), (b) broken MWA avg_cost_before = 9999 != 1000, (c) mismatched pool reserved_qty = 2 (no active web order)
    await dbPool.query(
      `INSERT INTO stock_movements (stock_pool_id, pool_seq, movement_type, qty_delta, reserved_delta, on_hand_before, on_hand_after, reserved_before, reserved_after, unit_cost_snapshot, avg_cost_before, avg_cost_after, reference_type, reference_id)
       VALUES ($1, 3, 'ADJUSTMENT_IN', 5.000, 0.000, 10.000, 15.000, 0.000, 0.000, 2000.0000, 9999.0000, 2000.0000, 'ADJUSTMENT', $2)`,
      [anomPoolId, randomUUID()],
    );
    await dbPool.query(
      `UPDATE stock_pools SET on_hand_qty = 20.000, reserved_qty = 2.000, last_movement_seq = 3 WHERE id = $1`,
      [anomPoolId],
    );

    const anomalyRec = await request(app.getHttpServer())
      .post('/api/v1/inventory/reconcile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ stockPoolId: anomPoolId })
      .expect(200);

    expect(anomalyRec.body.data.overallStatus).toBe('MISMATCH');
    expect(anomalyRec.body.data.anomalousPools).toBe(1);
    const codes = (
      anomalyRec.body.data.pools[0].anomalies as Array<{ code: string }>
    ).map((a) => a.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'BALANCE_AGGREGATE_MISMATCH',
        'SEQUENCE_GAP_OR_COUNT_MISMATCH',
        'MWA_COST_CHAIN_BROKEN',
        'LAST_MOVEMENT_POOL_MISMATCH',
        'WEB_RESERVATION_MISMATCH',
      ]),
    );

    // Confirm reconciliation is strictly read-only (pool balance was NOT modified)
    const untouched = await dbPool.query<{ on_hand_qty: string }>(
      `SELECT on_hand_qty::text FROM stock_pools WHERE id = $1`,
      [anomPoolId],
    );
    expect(untouched.rows[0].on_hand_qty).toBe('20.000');

    // Confirm audit log recorded STOCK_RECONCILIATION_MISMATCH
    const auditRes = await dbPool.query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE action = 'STOCK_RECONCILIATION_MISMATCH'`,
    );
    expect(auditRes.rows.length).toBeGreaterThanOrEqual(1);
  });
});
