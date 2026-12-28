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

describe('Tahap F & I — Website Orders Lifecycle, Reservation, Fulfillment Cost Snapshot & Payment Ledger (Real PG16)', () => {
  const baseUrl = resolveBaseDatabaseUrl();
  const adminUrl = withDatabaseName(baseUrl, 'postgres');
  const disposableDbName = `cahaya_maspul_web_test_${randomBytes(4).toString('hex')}`;
  const disposableUrl = withDatabaseName(baseUrl, disposableDbName);

  const ownerPassword = 'OwnerWebOrderPassword#2026';

  let adminPool: Pool;
  let dbPool: Pool;
  let app: INestApplication;
  let ownerToken: string;

  let poolId: string;
  let unitId: string; // sellPrice 15,000, cost 11,000

  const previousEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: adminUrl, max: 2, connectionTimeoutMillis: 5_000 });
    await adminPool.query(`CREATE DATABASE "${disposableDbName}"`);
    await runMigrations(disposableUrl);

    await bootstrapInitialOwner(disposableUrl, {
      username: 'owner_web',
      fullName: 'Owner Web Orders',
      password: ownerPassword,
    });

    const testEnv: Record<string, string> = {
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      DATABASE_URL: disposableUrl,
      JWT_SECRET: 'web_orders_payments_test_jwt_secret_32_chars_min',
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

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'owner_web', password: ownerPassword, clientType: 'WEB_ADMIN' })
      .expect(200);
    ownerToken = login.body.data.accessToken as string;

    const cat = await request(app.getHttpServer())
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Beras', slug: 'beras' })
      .expect(201);

    const prod = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'BRS-1KG',
        name: 'Beras Premium 1kg',
        slug: 'beras-premium-1kg',
        categoryId: cat.body.data.id as string,
        stockMode: 'SHARED',
        stockPools: [{ name: 'Stok Beras', baseUnit: 'kg', minStockQty: '5.000', targetStockQty: '50.000' }],
        units: [
          {
            stockPoolIndex: 0,
            name: 'Kemasan 1kg',
            unitSymbol: 'kg',
            deductionQty: '1.000',
            sellPrice: 15000,
            isDefaultWebUnit: true,
            isWebVisible: true,
          },
        ],
      })
      .expect(201);
    poolId = prod.body.data.stockPools[0].id as string;
    unitId = prod.body.data.units[0].id as string;

    // Opening balance: 10 kg @ Rp 11,000
    await request(app.getHttpServer())
      .post('/api/v1/inventory/opening-balance')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ stockPoolId: poolId, qty: '10.000', unitCost: '11000.0000' })
      .expect(201);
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

  it('executes full web order lifecycle: public create (no reserve, NULL cost) -> diproses (reserve) -> split/pending payments -> confirm/cancel -> siap_diambil -> selesai (WEB_ORDER_FULFILL + cost snapshot)', async () => {
    const createKey = randomUUID();
    const created = await request(app.getHttpServer())
      .post('/api/v1/public/web-orders')
      .set('Idempotency-Key', createKey)
      .send({
        customerName: 'Ibu Siti',
        customerPhone: '081234567899',
        pickupTimeNote: 'Jam 17.00 WITA',
        items: [{ productUnitId: unitId, qty: '4.000' }], // total = 60,000
      })
      .expect(201);

    const orderId = created.body.data.order.id as string;
    expect(created.body.data.order).toMatchObject({
      orderStatus: 'baru',
      paymentStatus: 'unpaid',
      stockReserved: false,
      totalAmount: 60000,
      totalCostAmount: null,
      grossProfitEstimate: null,
    });
    expect(created.body.data.items[0].avgUnitCostSnapshot).toBeNull();
    expect(created.body.data.items[0].lineCostTotal).toBeNull();

    // Idempotent replay on public web order uses actor_scope = 'public:web-order'
    const replayed = await request(app.getHttpServer())
      .post('/api/v1/public/web-orders')
      .set('Idempotency-Key', createKey)
      .send({
        customerName: 'Ibu Siti',
        customerPhone: '081234567899',
        pickupTimeNote: 'Jam 17.00 WITA',
        items: [{ productUnitId: unitId, qty: '4.000' }],
      })
      .expect(201);
    expect(replayed.headers['x-idempotent-replayed']).toBe('true');
    expect(replayed.body.data.order.id).toBe(orderId);

    const idempActor = await dbPool.query<{ actor_scope: string }>(
      `SELECT actor_scope FROM idempotency_records WHERE idempotency_key = $1`,
      [createKey],
    );
    expect(idempActor.rows[0].actor_scope).toBe('public:web-order');

    // Pool reserved_qty is still 0.000 while status = baru
    const poolBeforeRes = await dbPool.query<{ on_hand_qty: string; reserved_qty: string }>(
      `SELECT on_hand_qty::text, reserved_qty::text FROM stock_pools WHERE id = $1`,
      [poolId],
    );
    expect(poolBeforeRes.rows[0]).toEqual({ on_hand_qty: '10.000', reserved_qty: '0.000' });

    // Transition baru -> diproses (idempotent, reserves 4.000 kg, cost still NULL)
    const reserveKey = randomUUID();
    const diproses = await request(app.getHttpServer())
      .patch(`/api/v1/web-orders/${orderId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', reserveKey)
      .send({ orderStatus: 'diproses' })
      .expect(200);
    expect(diproses.body.data.order).toMatchObject({
      orderStatus: 'diproses',
      stockReserved: true,
      totalCostAmount: null,
    });

    // Retry of PATCH /web-orders/:id/status with same key replays without double-reserving!
    const diprosesReplay = await request(app.getHttpServer())
      .patch(`/api/v1/web-orders/${orderId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', reserveKey)
      .send({ orderStatus: 'diproses' })
      .expect(200);
    expect(diprosesReplay.headers['x-idempotent-replayed']).toBe('true');

    const poolAfterRes = await dbPool.query<{ on_hand_qty: string; reserved_qty: string }>(
      `SELECT on_hand_qty::text, reserved_qty::text FROM stock_pools WHERE id = $1`,
      [poolId],
    );
    expect(poolAfterRes.rows[0]).toEqual({ on_hand_qty: '10.000', reserved_qty: '4.000' });

    // Transition diproses -> siap_diambil (reservation kept, cost still NULL)
    await request(app.getHttpServer())
      .patch(`/api/v1/web-orders/${orderId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ orderStatus: 'siap_diambil' })
      .expect(200);

    // Cannot complete while unpaid -> 409 INVALID_STATUS_TRANSITION
    const earlyComplete = await request(app.getHttpServer())
      .patch(`/api/v1/web-orders/${orderId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ orderStatus: 'selesai' })
      .expect(409);
    expect(earlyComplete.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // Payments: create 1 PENDING bank transfer (20,000) to cancel, and 1 PENDING bank transfer (25,000) to confirm
    const pendingToCancel = await request(app.getHttpServer())
      .post(`/api/v1/web-orders/${orderId}/payments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        direction: 'IN',
        method: 'BANK_TRANSFER',
        status: 'PENDING',
        amount: 20000,
        externalReference: 'TRF-FAKE',
      })
      .expect(201);
    expect(pendingToCancel.body.data.webOrder.paymentStatus).toBe('unpaid'); // PENDING does not count!

    await request(app.getHttpServer())
      .patch(`/api/v1/payments/${pendingToCancel.body.data.payment.id as string}/cancel`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reason: 'Dana tidak masuk mutasi' })
      .expect(200);

    // Real DP PENDING (25,000) -> confirm -> partially_paid
    const dpPending = await request(app.getHttpServer())
      .post(`/api/v1/web-orders/${orderId}/payments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        direction: 'IN',
        method: 'BANK_TRANSFER',
        status: 'PENDING',
        amount: 25000,
        externalReference: 'TRF-REAL-DP',
      })
      .expect(201);
    const dpPayId = dpPending.body.data.payment.id as string;

    const confirmKey = randomUUID();
    const confirmed = await request(app.getHttpServer())
      .patch(`/api/v1/payments/${dpPayId}/confirm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', confirmKey)
      .expect(200);
    expect(confirmed.body.data.webOrder.paymentStatus).toBe('partially_paid');

    // Retry confirm with SAME key replays 200; NEW key rejected 409 INVALID_STATUS_TRANSITION
    const confirmReplay = await request(app.getHttpServer())
      .patch(`/api/v1/payments/${dpPayId}/confirm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', confirmKey)
      .expect(200);
    expect(confirmReplay.headers['x-idempotent-replayed']).toBe('true');

    await request(app.getHttpServer())
      .patch(`/api/v1/payments/${dpPayId}/confirm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .expect(409);

    // Completed payment cannot be cancelled -> 409 PAYMENT_IMMUTABLE
    const cancelCompleted = await request(app.getHttpServer())
      .patch(`/api/v1/payments/${dpPayId}/cancel`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reason: 'Coba batal completed' })
      .expect(409);
    expect(cancelCompleted.body.error.code).toBe('PAYMENT_IMMUTABLE');

    // Parallel overpayment concurrency test: remaining balance is 35,000 -> send TWO parallel 35,000 payments!
    // Exactly ONE must succeed (paid) and ONE must be rejected 422 PAYMENT_EXCEEDS_ORDER_TOTAL!
    const [payA, payB] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/web-orders/${orderId}/payments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('Idempotency-Key', randomUUID())
        .send({
          direction: 'IN',
          method: 'CASH',
          status: 'COMPLETED',
          amount: 35000,
          tenderedAmount: 50000,
        }),
      request(app.getHttpServer())
        .post(`/api/v1/web-orders/${orderId}/payments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('Idempotency-Key', randomUUID())
        .send({
          direction: 'IN',
          method: 'QRIS_MANUAL',
          status: 'COMPLETED',
          amount: 35000,
          externalReference: 'QRIS-RACE',
        }),
    ]);
    expect([payA.status, payB.status].sort()).toEqual([201, 422]);
    const rejectedPay = payA.status === 422 ? payA : payB;
    expect(rejectedPay.body.error.code).toBe('PAYMENT_EXCEEDS_ORDER_TOTAL');

    // Now payment_status = paid -> fulfill siap_diambil -> selesai!
    // Cost snapshot MUST be populated RIGHT NOW at WEB_ORDER_FULFILL (4 kg * Rp 11,000 = 44,000; profit = 60,000 - 44,000 = 16,000)
    const fulfilled = await request(app.getHttpServer())
      .patch(`/api/v1/web-orders/${orderId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ orderStatus: 'selesai' })
      .expect(200);

    expect(fulfilled.body.data.order).toMatchObject({
      orderStatus: 'selesai',
      paymentStatus: 'paid',
      stockReserved: false,
      totalAmount: 60000,
      totalCostAmount: 44000,
      grossProfitEstimate: 16000,
    });
    expect(fulfilled.body.data.items[0]).toMatchObject({
      avgUnitCostSnapshot: '11000.0000',
      lineCostTotal: 44000,
    });

    const poolAfterFulfill = await dbPool.query<{ on_hand_qty: string; reserved_qty: string }>(
      `SELECT on_hand_qty::text, reserved_qty::text FROM stock_pools WHERE id = $1`,
      [poolId],
    );
    expect(poolAfterFulfill.rows[0]).toEqual({ on_hand_qty: '6.000', reserved_qty: '0.000' });
  });

  it('prevents double reservation under parallel web order confirmations and releases reservation safely on cancellation + refund', async () => {
    // Remaining stock is 6.000 kg -> create 2 orders each needing 4.000 kg
    const o1 = await request(app.getHttpServer())
      .post('/api/v1/public/web-orders')
      .set('Idempotency-Key', randomUUID())
      .send({
        customerName: 'Pelanggan A',
        customerPhone: '081111111111',
        items: [{ productUnitId: unitId, qty: '4.000' }],
      })
      .expect(201);
    const o2 = await request(app.getHttpServer())
      .post('/api/v1/public/web-orders')
      .set('Idempotency-Key', randomUUID())
      .send({
        customerName: 'Pelanggan B',
        customerPhone: '082222222222',
        items: [{ productUnitId: unitId, qty: '4.000' }],
      })
      .expect(201);

    const o1Id = o1.body.data.order.id as string;
    const o2Id = o2.body.data.order.id as string;

    // Confirm both in parallel -> only ONE can reserve 4 kg out of 6 kg!
    const [res1, res2] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/api/v1/web-orders/${o1Id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('Idempotency-Key', randomUUID())
        .send({ orderStatus: 'diproses' }),
      request(app.getHttpServer())
        .patch(`/api/v1/web-orders/${o2Id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('Idempotency-Key', randomUUID())
        .send({ orderStatus: 'diproses' }),
    ]);

    expect([res1.status, res2.status].sort()).toEqual([200, 409]);
    const winnerId = res1.status === 200 ? o1Id : o2Id;

    // Record DP transfer 30,000 on winner, then cancel winner -> releases reservation cleanly + refund OUT
    await request(app.getHttpServer())
      .post(`/api/v1/web-orders/${winnerId}/payments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        direction: 'IN',
        method: 'BANK_TRANSFER',
        status: 'COMPLETED',
        amount: 30000,
        externalReference: 'TRF-DP-CANCEL',
      })
      .expect(201);

    const cancelled = await request(app.getHttpServer())
      .patch(`/api/v1/web-orders/${winnerId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ orderStatus: 'dibatalkan', cancellationReason: 'Pelanggan batal ambil' })
      .expect(200);
    expect(cancelled.body.data.order).toMatchObject({
      orderStatus: 'dibatalkan',
      stockReserved: false,
      totalCostAmount: null,
    });

    // Attempting a second cancel with a new key MUST fail 409 (no double release!)
    await request(app.getHttpServer())
      .patch(`/api/v1/web-orders/${winnerId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ orderStatus: 'dibatalkan', cancellationReason: 'Double cancel' })
      .expect(409);

    // Partial refund 10,000 -> partially_refunded, then remaining 20,000 -> refunded
    const ref1 = await request(app.getHttpServer())
      .post(`/api/v1/web-orders/${winnerId}/payments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        direction: 'OUT',
        method: 'BANK_TRANSFER',
        amount: 10000,
        externalReference: 'TRF-REF-1',
      })
      .expect(201);
    expect(ref1.body.data.webOrder.paymentStatus).toBe('partially_refunded');

    const ref2 = await request(app.getHttpServer())
      .post(`/api/v1/web-orders/${winnerId}/payments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        direction: 'OUT',
        method: 'BANK_TRANSFER',
        amount: 20000,
        externalReference: 'TRF-REF-2',
      })
      .expect(201);
    expect(ref2.body.data.webOrder.paymentStatus).toBe('refunded');

    // Final pool state: on_hand = 6.000, reserved = 0.000, reconciliation PASSED!
    const poolFinal = await dbPool.query<{ on_hand_qty: string; reserved_qty: string }>(
      `SELECT on_hand_qty::text, reserved_qty::text FROM stock_pools WHERE id = $1`,
      [poolId],
    );
    expect(poolFinal.rows[0]).toEqual({ on_hand_qty: '6.000', reserved_qty: '0.000' });

    const rec = await request(app.getHttpServer())
      .post('/api/v1/inventory/reconcile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(200);
    expect(rec.body.data.overallStatus).toBe('PASSED');
  });
});
