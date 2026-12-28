import 'reflect-metadata';

import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configureApp } from '../src/app.bootstrap.js';
import { AppCoreModule } from '../src/app-core.module.js';
import { OwnerApprovalService } from '../src/auth/owner-approval.service.js';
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

describe('Tahap E, F, G & H — Owner PIN, Discount Approval, POS Checkout, Concurrency & Returns/Reversal (Real PG16)', () => {
  const baseUrl = resolveBaseDatabaseUrl();
  const adminUrl = withDatabaseName(baseUrl, 'postgres');
  const disposableDbName = `cahaya_maspul_pos_test_${randomBytes(4).toString('hex')}`;
  const disposableUrl = withDatabaseName(baseUrl, disposableDbName);

  const ownerPassword = 'OwnerPosPassword#2026';
  const cashierPassword = 'CashierPosPassword#2026';
  const ownerPin = '482916';
  const deviceUuid1 = randomUUID();
  const deviceUuid2 = randomUUID();

  let adminPool: Pool;
  let dbPool: Pool;
  let app: INestApplication;

  let ownerToken: string;
  let cashierPosToken1: string;
  let cashierPosToken2: string;

  let poolPackagedId: string;
  let unitPackagedId: string; // sellPrice 20,000, cost 15,000
  let poolBulkId: string;
  let unitBulkId: string; // allowFractionalQty = true, sellPrice 16,000/kg, cost 12,000/kg

  const previousEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: adminUrl, max: 2, connectionTimeoutMillis: 5_000 });
    await adminPool.query(`CREATE DATABASE "${disposableDbName}"`);
    await runMigrations(disposableUrl);

    await bootstrapInitialOwner(disposableUrl, {
      username: 'owner_pos',
      fullName: 'Owner POS',
      password: ownerPassword,
    });

    const testEnv: Record<string, string> = {
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      DATABASE_URL: disposableUrl,
      JWT_SECRET: 'pos_approval_returns_jwt_secret_minimum_32_chars_long',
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

    // Owner login
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'owner_pos', password: ownerPassword, clientType: 'WEB_ADMIN' })
      .expect(200);
    ownerToken = ownerLogin.body.data.accessToken as string;

    // Create 2 Cashiers + 2 active POS devices
    for (const [uname, devUuid] of [
      ['kasir_satu', deviceUuid1],
      ['kasir_dua', deviceUuid2],
    ] as const) {
      await request(app.getHttpServer())
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ username: uname, fullName: `Kasir ${uname}`, password: cashierPassword })
        .expect(201);

      const pending = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          username: uname,
          password: cashierPassword,
          clientType: 'POS',
          deviceIdentifier: devUuid,
          deviceName: `HP ${uname}`,
        })
        .expect(200);

      await request(app.getHttpServer())
        .post(`/api/v1/devices/${pending.body.data.device.id as string}/activate`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);

      const upgraded = await request(app.getHttpServer())
        .post('/api/v1/auth/session/upgrade')
        .set('Authorization', `Bearer ${pending.body.data.accessToken as string}`)
        .set('X-Device-Id', devUuid)
        .expect(200);

      if (uname === 'kasir_satu') cashierPosToken1 = upgraded.body.data.accessToken as string;
      else cashierPosToken2 = upgraded.body.data.accessToken as string;
    }

    // Create category & 2 products (packaged + bulk)
    const cat = await request(app.getHttpServer())
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Bahan Pokok', slug: 'bahan-pokok' })
      .expect(201);
    const catId = cat.body.data.id as string;

    const prodPkg = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'MNYK-1L',
        name: 'Minyak Goreng 1L',
        slug: 'minyak-goreng-1l',
        categoryId: catId,
        stockMode: 'SHARED',
        stockPools: [{ name: 'Stok Utama', baseUnit: 'btl', minStockQty: '2.000', targetStockQty: '20.000' }],
        units: [
          {
            stockPoolIndex: 0,
            name: 'Botol 1L',
            unitSymbol: 'btl',
            deductionQty: '1.000',
            sellPrice: 20000,
            isDefaultWebUnit: true,
            codes: [{ codeType: 'FACTORY_BARCODE', code: '8990001112223' }],
          },
        ],
      })
      .expect(201);
    poolPackagedId = prodPkg.body.data.stockPools[0].id as string;
    unitPackagedId = prodPkg.body.data.units[0].id as string;

    const prodBulk = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'GULA-CURAH',
        name: 'Gula Pasir Curah',
        slug: 'gula-pasir-curah',
        categoryId: catId,
        stockMode: 'SHARED',
        stockPools: [{ name: 'Stok Curah', baseUnit: 'kg', minStockQty: '5.000', targetStockQty: '50.000' }],
        units: [
          {
            stockPoolIndex: 0,
            name: 'Kilogram',
            unitSymbol: 'kg',
            deductionQty: '1.000',
            sellPrice: 16000,
            allowFractionalQty: true,
            isDefaultWebUnit: true,
          },
        ],
      })
      .expect(201);
    poolBulkId = prodBulk.body.data.stockPools[0].id as string;
    unitBulkId = prodBulk.body.data.units[0].id as string;

    // Opening balances: 20 btl @ Rp 15,000; 25.000 kg @ Rp 12,000
    await request(app.getHttpServer())
      .post('/api/v1/inventory/opening-balance')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ stockPoolId: poolPackagedId, qty: '20.000', unitCost: '15000.0000' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/inventory/opening-balance')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ stockPoolId: poolBulkId, qty: '25.000', unitCost: '12000.0000' })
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

  it('enforces OPEN-02 Owner PIN lifecycle (unset rejection, validation, Argon2id storage, rate limit, no Owner session elevation, audit)', async () => {
    // Before PIN is set (bootstrap left pin_hash = NULL), approval MUST return 409 OWNER_PIN_NOT_SET
    const notSetRes = await request(app.getHttpServer())
      .post('/api/v1/auth/owner-approval')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .send({ ownerPin, productUnitId: unitPackagedId, finalUnitPrice: 14000 })
      .expect(409);
    expect(notSetRes.body.error.code).toBe('OWNER_PIN_NOT_SET');

    // Invalid 5-digit PIN rejected 400
    await request(app.getHttpServer())
      .put('/api/v1/auth/owner-pin')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ currentPassword: ownerPassword, pin: '12345', confirmPin: '12345' })
      .expect(400);

    // Wrong current password rejected 401
    await request(app.getHttpServer())
      .put('/api/v1/auth/owner-pin')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ currentPassword: 'WrongPassword#99', pin: ownerPin, confirmPin: ownerPin })
      .expect(401);

    // Cashier cannot set Owner PIN
    await request(app.getHttpServer())
      .put('/api/v1/auth/owner-pin')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .send({ currentPassword: cashierPassword, pin: ownerPin, confirmPin: ownerPin })
      .expect(403);

    // Owner sets 6-digit PIN securely
    const pinSetRes = await request(app.getHttpServer())
      .put('/api/v1/auth/owner-pin')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ currentPassword: ownerPassword, pin: ownerPin, confirmPin: ownerPin })
      .expect(200);
    expect(pinSetRes.body.data).toEqual({ pinConfigured: true });
    expect(JSON.stringify(pinSetRes.body)).not.toContain(ownerPin);

    // Stored in DB as Argon2id hash, never plaintext
    const ownerRow = await dbPool.query<{ pin_hash: string }>(
      `SELECT pin_hash FROM users WHERE username = 'owner_pos'`,
    );
    expect(ownerRow.rows[0].pin_hash).toMatch(/^\$argon2id\$/);

    // Wrong PIN rejected 401 INVALID_OWNER_PIN and audited without leaking PIN
    const wrongPinRes = await request(app.getHttpServer())
      .post('/api/v1/auth/owner-approval')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .send({ ownerPin: '000000', productUnitId: unitPackagedId, finalUnitPrice: 14000 })
      .expect(401);
    expect(wrongPinRes.body.error.code).toBe('INVALID_OWNER_PIN');

    // Correct PIN issues approvalToken WITHOUT granting Owner session to Cashier
    const okApproval = await request(app.getHttpServer())
      .post('/api/v1/auth/owner-approval')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .send({ ownerPin, productUnitId: unitPackagedId, finalUnitPrice: 14000 })
      .expect(200);
    expect(okApproval.body.data.approvalMethod).toBe('OWNER_PIN');
    expect(okApproval.body.data.approvalToken).toBeTruthy();

    // approvalToken cannot be used as Bearer auth on Owner routes!
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${okApproval.body.data.approvalToken as string}`)
      .expect(401);

    // Audit logs recorded both DENIED and GRANTED, and never store plaintext PIN
    const audits = await dbPool.query<{ action: string; metadata: unknown }>(
      `SELECT action, metadata FROM audit_logs WHERE action IN ('OWNER_PIN_SET', 'OWNER_APPROVAL_DENIED', 'OWNER_APPROVAL_GRANTED')`,
    );
    const actions = audits.rows.map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining(['OWNER_PIN_SET', 'OWNER_APPROVAL_DENIED', 'OWNER_APPROVAL_GRANTED']),
    );
    expect(JSON.stringify(audits.rows)).not.toContain(ownerPin);
  });

  it('enforces OPEN-03 discount & at/below-cost rules (5% allowed > cost; >5%, ==cost, <cost require valid single-use PIN token) and POS sync/lookup/cart validate', async () => {
    // 1. Sync catalog & lookup barcode
    const syncRes = await request(app.getHttpServer())
      .get('/api/v1/pos/sync/catalog')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .expect(200);
    expect(syncRes.body.data.policy.maxCashierDiscountPct).toBe('5.00');
    expect(syncRes.body.data.products.length).toBe(2);

    const lookupRes = await request(app.getHttpServer())
      .get('/api/v1/pos/lookup/code/8990001112223')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .expect(200);
    expect(lookupRes.body.data.productUnitId).toBe(unitPackagedId);
    expect(lookupRes.body.data.sellPrice).toBe(20000);

    // Cart validate read-only checks: discrete unit rejects fractional qty, stale price flagged, stock untouched
    const valRes = await request(app.getHttpServer())
      .post('/api/v1/pos/cart/validate')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .send({
        items: [
          {
            productUnitId: unitPackagedId,
            qty: '1.500',
            expectedDefaultUnitPrice: 19000,
          },
        ],
      })
      .expect(200);
    expect(valRes.body.data.valid).toBe(false);
    const issueCodes = (
      valRes.body.data.items[0].issues as Array<{ code: string }>
    ).map((i) => i.code);
    expect(issueCodes).toEqual(expect.arrayContaining(['FRACTIONAL_QTY_NOT_ALLOWED', 'PRICE_CHANGED']));

    // 2. Rp 19,000 (exact 5%, > Rp 15,000 cost) -> checkout SUCCEEDS without Owner approval!
    const sale5Pct = await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: unitPackagedId,
            qty: '1.000',
            codeScanned: '8990001112223',
            overridePrice: 19000,
            overrideReason: 'Diskon 5% pelanggan tetap',
          },
        ],
        payments: [{ method: 'CASH', amount: 19000, tenderedAmount: 20000 }],
      })
      .expect(201);
    expect(sale5Pct.body.data.sale.paymentStatus).toBe('paid');
    expect(sale5Pct.body.data.payments[0].changeAmount).toBe(1000);

    // Override NEVER mutates product_units.sell_price or price_histories
    const unitAfterOverride = await dbPool.query<{ sell_price: string }>(
      `SELECT sell_price::text FROM product_units WHERE id = $1`,
      [unitPackagedId],
    );
    expect(unitAfterOverride.rows[0].sell_price).toBe('20000');

    // 3. Rp 18,000 (10% > 5%, > cost), Rp 15,000 (== cost), Rp 14,000 (< cost) ALL rejected without token!
    for (const blockedPrice of [18000, 15000, 14000]) {
      const rejected = await request(app.getHttpServer())
        .post('/api/v1/pos/sales')
        .set('Authorization', `Bearer ${cashierPosToken1}`)
        .set('X-Device-Id', deviceUuid1)
        .set('Idempotency-Key', randomUUID())
        .send({
          items: [
            {
              productUnitId: unitPackagedId,
              qty: '1.000',
              overridePrice: blockedPrice,
              overrideReason: 'Test override',
            },
          ],
          payments: [{ method: 'CASH', amount: blockedPrice, tenderedAmount: blockedPrice }],
        })
        .expect(403);
      expect(rejected.body.error.code).toBe('OVERRIDE_APPROVAL_REQUIRED');
    }

    // 4. Obtain valid approvalToken for Rp 15,000 (equal to cost)
    const approval15k = await request(app.getHttpServer())
      .post('/api/v1/auth/owner-approval')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .send({ ownerPin, productUnitId: unitPackagedId, finalUnitPrice: 15000 })
      .expect(200);
    const token15k = approval15k.body.data.approvalToken as string;

    // Wrong price (tampering client request to 14,000 with 15,000 token) MUST fail!
    await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: unitPackagedId,
            qty: '1.000',
            overridePrice: 14000,
            overrideReason: 'Manipulasi harga',
            approvalToken: token15k,
          },
        ],
        payments: [{ method: 'CASH', amount: 14000, tenderedAmount: 14000 }],
      })
      .expect(403);

    // Matching Rp 15,000 checkout succeeds with split payment (CASH + QRIS_MANUAL)!
    const saleAtCost = await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: unitPackagedId,
            qty: '1.000',
            overridePrice: 15000,
            overrideReason: 'Harga modal disetujui Owner',
            approvalToken: token15k,
          },
        ],
        payments: [
          { method: 'CASH', amount: 5000, tenderedAmount: 10000 },
          { method: 'QRIS_MANUAL', amount: 10000, externalReference: 'QRIS-001' },
        ],
      })
      .expect(201);
    expect(saleAtCost.body.data.items[0].overrideApprovalMethod).toBe('OWNER_PIN');
    expect(saleAtCost.body.data.payments).toHaveLength(2);

    // Reusing the SAME approvalToken on a second transaction MUST be rejected!
    await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: unitPackagedId,
            qty: '1.000',
            overridePrice: 15000,
            overrideReason: 'Reuse token',
            approvalToken: token15k,
          },
        ],
        payments: [{ method: 'CASH', amount: 15000, tenderedAmount: 15000 }],
      })
      .expect(403);

    // Expired approvalToken MUST be rejected!
    const jwtService = app.get(JwtService);
    const expiredApproval = await jwtService.signAsync(
      {
        type: 'OWNER_OVERRIDE_APPROVAL',
        jti: randomUUID(),
        approverId: randomUUID(),
        cashierId: randomUUID(),
        deviceId: randomUUID(),
        productUnitId: unitPackagedId,
        finalUnitPrice: 14000,
      },
      { expiresIn: -10 },
    );
    await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: unitPackagedId,
            qty: '1.000',
            overridePrice: 14000,
            overrideReason: 'Expired',
            approvalToken: expiredApproval,
          },
        ],
        payments: [{ method: 'CASH', amount: 14000, tenderedAmount: 14000 }],
      })
      .expect(403);

    // Owner updates maxCashierDiscountPct to 10.00 -> Rp 18,000 (10%, > cost) now allowed without approval!
    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ maxCashierDiscountPct: '10.00' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: unitPackagedId,
            qty: '1.000',
            overridePrice: 18000,
            overrideReason: 'Diskon 10% sesuai batas baru',
          },
        ],
        payments: [{ method: 'CASH', amount: 18000, tenderedAmount: 20000 }],
      })
      .expect(201);

    // Restore default 5.00%
    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ maxCashierDiscountPct: '5.00' })
      .expect(200);
  });

  it('prevents overselling under parallel POS checkouts competing for the last unit of stock', async () => {
    // Check current packaged stock (started 20, sold 3 => 17 remaining); adjust down to leave exactly 1.000 btl!
    await request(app.getHttpServer())
      .post('/api/v1/inventory/adjustments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ stockPoolId: poolPackagedId, direction: 'OUT', qty: '16.000', reason: 'Simulasi stok terakhir' })
      .expect(201);

    // Two cashiers on two devices checkout the LAST 1 bottle in parallel!
    const [c1, c2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/pos/sales')
        .set('Authorization', `Bearer ${cashierPosToken1}`)
        .set('X-Device-Id', deviceUuid1)
        .set('Idempotency-Key', randomUUID())
        .send({
          items: [{ productUnitId: unitPackagedId, qty: '1.000' }],
          payments: [{ method: 'CASH', amount: 20000, tenderedAmount: 20000 }],
        }),
      request(app.getHttpServer())
        .post('/api/v1/pos/sales')
        .set('Authorization', `Bearer ${cashierPosToken2}`)
        .set('X-Device-Id', deviceUuid2)
        .set('Idempotency-Key', randomUUID())
        .send({
          items: [{ productUnitId: unitPackagedId, qty: '1.000' }],
          payments: [{ method: 'CASH', amount: 20000, tenderedAmount: 20000 }],
        }),
    ]);

    const statuses = [c1.status, c2.status].sort();
    expect(statuses).toEqual([201, 409]);
    const failed = c1.status === 409 ? c1 : c2;
    expect(failed.body.error.code).toBe('INSUFFICIENT_STOCK');

    const poolAfter = await dbPool.query<{ on_hand_qty: string }>(
      `SELECT on_hand_qty::text FROM stock_pools WHERE id = $1`,
      [poolPackagedId],
    );
    expect(poolAfter.rows[0].on_hand_qty).toBe('0.000');

    // Replenish +10 btl for return tests
    await request(app.getHttpServer())
      .post('/api/v1/inventory/adjustments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ stockPoolId: poolPackagedId, direction: 'IN', qty: '10.000', reason: 'Restock test' })
      .expect(201);
  });

  it('enforces OPEN-04 REVERSAL, packaged RETURN, bulk/opened DAMAGED_NO_RESTOCK, refund method rules, and concurrent return locking', async () => {
    // 1. Sale paid via QRIS_MANUAL (2 btl packaged = 40,000) for REVERSAL same-day vs cross-day + refund method policy
    const qrisSale = await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [{ productUnitId: unitPackagedId, qty: '2.000' }],
        payments: [{ method: 'QRIS_MANUAL', amount: 40000, externalReference: 'QRIS-REV-1' }],
      })
      .expect(201);
    const qrisSaleId = qrisSale.body.data.sale.id as string;
    const qrisSaleItemId = qrisSale.body.data.items[0].id as string;

    // Cashier cannot authorize return/reversal
    await request(app.getHttpServer())
      .post(`/api/v1/pos/sales/${qrisSaleId}/returns`)
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        returnType: 'REVERSAL',
        reason: 'Salah input',
        items: [{ saleItemId: qrisSaleItemId, qtyReturned: '2.000', restockCondition: 'GOOD_RESTOCK' }],
        refundPayments: [{ method: 'BANK_TRANSFER', amount: 40000 }],
      })
      .expect(403);

    // Refund CASH for non-cash QRIS payment WITHOUT explicit Owner override flag rejected 422
    const badCashRefund = await request(app.getHttpServer())
      .post(`/api/v1/pos/sales/${qrisSaleId}/returns`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        returnType: 'REVERSAL',
        reason: 'Salah input kasir',
        items: [{ saleItemId: qrisSaleItemId, qtyReturned: '2.000', restockCondition: 'GOOD_RESTOCK' }],
        refundPayments: [{ method: 'CASH', amount: 40000 }],
      })
      .expect(422);
    expect(badCashRefund.body.error.code).toBe('RETURN_POLICY_VIOLATION');

    // Same-day REVERSAL with BANK_TRANSFER succeeds -> full restock (+2) + status REVERSED + paymentStatus refunded
    const revOk = await request(app.getHttpServer())
      .post(`/api/v1/pos/sales/${qrisSaleId}/returns`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        returnType: 'REVERSAL',
        reason: 'Salah input qty oleh kasir',
        items: [{ saleItemId: qrisSaleItemId, qtyReturned: '2.000', restockCondition: 'GOOD_RESTOCK' }],
        refundPayments: [{ method: 'BANK_TRANSFER', amount: 40000, externalReference: 'TRF-REF-01' }],
      })
      .expect(201);
    expect(revOk.body.data.sale).toEqual({ id: qrisSaleId, status: 'REVERSED', paymentStatus: 'refunded' });

    // 2. Sale for packaged return (2 btl = 40,000 CASH) -> test receipt check, concurrent partial return race, and >48h / cross-day REVERSAL
    const pkgSale = await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [{ productUnitId: unitPackagedId, qty: '2.000' }],
        payments: [{ method: 'CASH', amount: 40000, tenderedAmount: 50000 }],
      })
      .expect(201);
    const pkgSaleId = pkgSale.body.data.sale.id as string;
    const pkgReceipt = pkgSale.body.data.sale.receiptNumber as string;
    const pkgItemId = pkgSale.body.data.items[0].id as string;

    // Missing receipt rejected 422 RETURN_POLICY_VIOLATION
    await request(app.getHttpServer())
      .post(`/api/v1/pos/sales/${pkgSaleId}/returns`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        returnType: 'PARTIAL_RETURN',
        reason: 'Tukar kemasan',
        items: [{ saleItemId: pkgItemId, qtyReturned: '1.000', restockCondition: 'GOOD_RESTOCK' }],
        refundPayments: [{ method: 'CASH', amount: 20000 }],
      })
      .expect(422);

    // Two parallel returns each requesting 2.000 btl (full qty) -> EXACTLY 1 succeeds, 1 rejected!
    const [retA, retB] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/pos/sales/${pkgSaleId}/returns`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('Idempotency-Key', randomUUID())
        .send({
          returnType: 'PARTIAL_RETURN',
          receiptNumber: pkgReceipt,
          reason: 'Retur kemasan utuh 1',
          items: [{ saleItemId: pkgItemId, qtyReturned: '2.000', restockCondition: 'GOOD_RESTOCK' }],
          refundPayments: [{ method: 'CASH', amount: 40000 }],
        }),
      request(app.getHttpServer())
        .post(`/api/v1/pos/sales/${pkgSaleId}/returns`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('Idempotency-Key', randomUUID())
        .send({
          returnType: 'PARTIAL_RETURN',
          receiptNumber: pkgReceipt,
          reason: 'Retur kemasan utuh 2',
          items: [{ saleItemId: pkgItemId, qtyReturned: '2.000', restockCondition: 'GOOD_RESTOCK' }],
          refundPayments: [{ method: 'CASH', amount: 40000 }],
        }),
    ]);
    expect([retA.status, retB.status].sort()).toEqual([201, 409]); // second sees FULLY_RETURNED!

    // 3. Backdated sale (yesterday WITA and > 48h ago): REVERSAL & packaged RETURN both rejected!
    const oldSale = await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [{ productUnitId: unitPackagedId, qty: '1.000' }],
        payments: [{ method: 'CASH', amount: 20000, tenderedAmount: 20000 }],
      })
      .expect(201);
    const oldSaleId = oldSale.body.data.sale.id as string;
    const oldReceipt = oldSale.body.data.sale.receiptNumber as string;
    const oldItemId = oldSale.body.data.items[0].id as string;

    await dbPool.query(`UPDATE sales SET completed_at = NOW() - INTERVAL '49 hours' WHERE id = $1`, [
      oldSaleId,
    ]);

    await request(app.getHttpServer())
      .post(`/api/v1/pos/sales/${oldSaleId}/returns`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        returnType: 'REVERSAL',
        reason: 'Lewat hari operasional',
        items: [{ saleItemId: oldItemId, qtyReturned: '1.000', restockCondition: 'GOOD_RESTOCK' }],
        refundPayments: [{ method: 'CASH', amount: 20000 }],
      })
      .expect(422);

    await request(app.getHttpServer())
      .post(`/api/v1/pos/sales/${oldSaleId}/returns`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        returnType: 'FULL_RETURN',
        receiptNumber: oldReceipt,
        reason: 'Lewat 48 jam',
        items: [{ saleItemId: oldItemId, qtyReturned: '1.000', restockCondition: 'GOOD_RESTOCK' }],
        refundPayments: [{ method: 'CASH', amount: 20000 }],
      })
      .expect(422);

    // 4. Bulk / fractional product (Gula 1.500 kg = 24,000 CASH): change-of-mind rejected, defective DAMAGED_NO_RESTOCK succeeds WITHOUT restocking!
    const bulkSale = await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [{ productUnitId: unitBulkId, qty: '1.500' }],
        payments: [{ method: 'CASH', amount: 24000, tenderedAmount: 25000 }],
      })
      .expect(201);
    const bulkSaleId = bulkSale.body.data.sale.id as string;
    const bulkReceipt = bulkSale.body.data.sale.receiptNumber as string;
    const bulkItemId = bulkSale.body.data.items[0].id as string;

    const bulkStockBefore = (
      await dbPool.query<{ on_hand_qty: string }>(
        `SELECT on_hand_qty::text FROM stock_pools WHERE id = $1`,
        [poolBulkId],
      )
    ).rows[0].on_hand_qty;
    expect(bulkStockBefore).toBe('23.500');

    // Change-of-mind rejected 422
    await request(app.getHttpServer())
      .post(`/api/v1/pos/sales/${bulkSaleId}/returns`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        returnType: 'PARTIAL_RETURN',
        receiptNumber: bulkReceipt,
        reason: 'Berubah pikiran',
        items: [
          {
            saleItemId: bulkItemId,
            qtyReturned: '0.500',
            restockCondition: 'DAMAGED_NO_RESTOCK',
            goodsCategory: 'BULK_PERISHABLE_OPENED',
            isDefectiveAtPurchase: false,
          },
        ],
        refundPayments: [{ method: 'CASH', amount: 8000 }],
      })
      .expect(422);

    // Defective at purchase with DAMAGED_NO_RESTOCK succeeds and does NOT increase stock!
    const dmgRet = await request(app.getHttpServer())
      .post(`/api/v1/pos/sales/${bulkSaleId}/returns`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        returnType: 'PARTIAL_RETURN',
        receiptNumber: bulkReceipt,
        reason: 'Gula basah/cacat saat ditimbang',
        items: [
          {
            saleItemId: bulkItemId,
            qtyReturned: '0.500',
            restockCondition: 'DAMAGED_NO_RESTOCK',
            goodsCategory: 'BULK_PERISHABLE_OPENED',
            isDefectiveAtPurchase: true,
          },
        ],
        refundPayments: [{ method: 'CASH', amount: 8000 }],
      })
      .expect(201);
    expect(dmgRet.body.data.sale).toEqual({
      id: bulkSaleId,
      status: 'PARTIALLY_RETURNED',
      paymentStatus: 'partially_refunded',
    });

    const bulkStockAfter = (
      await dbPool.query<{ on_hand_qty: string }>(
        `SELECT on_hand_qty::text FROM stock_pools WHERE id = $1`,
        [poolBulkId],
      )
    ).rows[0].on_hand_qty;
    expect(bulkStockAfter).toBe('23.500'); // unchanged!

    // Final reconciliation MUST PASS
    const recRes = await request(app.getHttpServer())
      .post('/api/v1/inventory/reconcile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(200);
    expect(recRes.body.data.overallStatus).toBe('PASSED');
  });

  it('enforces rate limiting (429 RATE_LIMITED) on POST /api/v1/auth/owner-approval', async () => {
    const prevMax = process.env.LOGIN_RATE_LIMIT_MAX;
    process.env.LOGIN_RATE_LIMIT_MAX = '2';

    let limitedApp: INestApplication | undefined;
    try {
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

      limitedApp = moduleRef.createNestApplication();
      configureApp(limitedApp);
      await limitedApp.init();

      for (let i = 0; i < 2; i += 1) {
        await request(limitedApp.getHttpServer())
          .post('/api/v1/auth/owner-approval')
          .set('Authorization', `Bearer ${cashierPosToken1}`)
          .set('X-Device-Id', deviceUuid1)
          .send({ ownerPin: '999999', productUnitId: unitPackagedId, finalUnitPrice: 14000 })
          .expect(401);
      }

      const throttled = await request(limitedApp.getHttpServer())
        .post('/api/v1/auth/owner-approval')
        .set('Authorization', `Bearer ${cashierPosToken1}`)
        .set('X-Device-Id', deviceUuid1)
        .send({ ownerPin: '999999', productUnitId: unitPackagedId, finalUnitPrice: 14000 })
        .expect(429);
      expect(throttled.body.error.code).toBe('RATE_LIMITED');
    } finally {
      if (limitedApp) await limitedApp.close();
      if (prevMax === undefined) delete process.env.LOGIN_RATE_LIMIT_MAX;
      else process.env.LOGIN_RATE_LIMIT_MAX = prevMax;
    }
  });

  it('persists single-use approvalToken across API restarts, prevents parallel token reuse, preserves token on failed checkout rollback, enforces context binding, cleans up expired rows, and enforces OPEN-03 at-cost rule even within 5% discount', async () => {
    const jwtService = app.get(JwtService);

    // Ensure sufficient stock for packaged item (+10 btl)
    await request(app.getHttpServer())
      .post('/api/v1/inventory/adjustments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ stockPoolId: poolPackagedId, direction: 'IN', qty: '10.000', reason: 'Stock untuk uji hardening token' })
      .expect(201);

    // -------------------------------------------------------------------------
    // 1. Persisted consumption + simulated API restart (fresh NestJS instance)
    // -------------------------------------------------------------------------
    const restartApprovalRes = await request(app.getHttpServer())
      .post('/api/v1/auth/owner-approval')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .send({ ownerPin, productUnitId: unitPackagedId, finalUnitPrice: 14000 })
      .expect(200);
    const restartToken = restartApprovalRes.body.data.approvalToken as string;
    const restartDecoded = jwtService.decode<{ jti: string }>(restartToken);

    // Wrong context binding checks BEFORE consuming:
    // a) Different cashier / device (kasir_dua + deviceUuid2) MUST be rejected 403
    await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken2}`)
      .set('X-Device-Id', deviceUuid2)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: unitPackagedId,
            qty: '1.000',
            overridePrice: 14000,
            overrideReason: 'Cross-device token misuse',
            approvalToken: restartToken,
          },
        ],
        payments: [{ method: 'CASH', amount: 14000, tenderedAmount: 14000 }],
      })
      .expect(403);

    // b) Different productUnitId (unitBulkId) MUST be rejected 403
    await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: unitBulkId,
            qty: '1.000',
            overridePrice: 14000,
            overrideReason: 'Cross-product token misuse',
            approvalToken: restartToken,
          },
        ],
        payments: [{ method: 'CASH', amount: 14000, tenderedAmount: 14000 }],
      })
      .expect(403);

    // Consume token once on primary app instance
    const firstSale = await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: unitPackagedId,
            qty: '1.000',
            overridePrice: 14000,
            overrideReason: 'Uji persistensi restart',
            approvalToken: restartToken,
          },
        ],
        payments: [{ method: 'CASH', amount: 14000, tenderedAmount: 14000 }],
      })
      .expect(201);
    const firstSaleId = firstSale.body.data.sale.id as string;

    // Verify persisted row in PostgreSQL (linked to sale_id, zero PIN/secret stored)
    const persistedRow = await dbPool.query<{
      jti: string;
      sale_id: string | null;
      final_unit_price: string;
    }>(
      `SELECT jti, sale_id, final_unit_price::text
       FROM owner_approval_token_consumptions
       WHERE jti = $1`,
      [restartDecoded.jti],
    );
    expect(persistedRow.rows).toHaveLength(1);
    expect(persistedRow.rows[0].sale_id).toBe(firstSaleId);
    expect(persistedRow.rows[0].final_unit_price).toBe('14000');
    expect(JSON.stringify(persistedRow.rows[0])).not.toContain(ownerPin);

    // Boot a SECOND fresh NestJS app instance pointing to the same DB (simulates full API restart / multi-instance)
    let restartedApp: INestApplication | undefined;
    try {
      const restartedModule = await Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({
            isGlobal: true,
            ignoreEnvFile: true,
            validationSchema: envSchema,
          }),
          AppCoreModule,
        ],
      }).compile();

      restartedApp = restartedModule.createNestApplication();
      configureApp(restartedApp);
      await restartedApp.init();

      // Cart validate on restarted instance MUST detect token as already consumed
      const postRestartValidate = await request(restartedApp.getHttpServer())
        .post('/api/v1/pos/cart/validate')
        .set('Authorization', `Bearer ${cashierPosToken1}`)
        .set('X-Device-Id', deviceUuid1)
        .send({
          items: [
            {
              productUnitId: unitPackagedId,
              qty: '1.000',
              overridePrice: 14000,
              overrideReason: 'Validasi setelah restart',
              approvalToken: restartToken,
            },
          ],
        })
        .expect(200);
      expect(postRestartValidate.body.data.valid).toBe(false);
      expect(postRestartValidate.body.data.items[0].approvalValid).toBe(false);

      // Checkout on restarted instance MUST reject reused token with 403 OVERRIDE_APPROVAL_REQUIRED
      const postRestartCheckout = await request(restartedApp.getHttpServer())
        .post('/api/v1/pos/sales')
        .set('Authorization', `Bearer ${cashierPosToken1}`)
        .set('X-Device-Id', deviceUuid1)
        .set('Idempotency-Key', randomUUID())
        .send({
          items: [
            {
              productUnitId: unitPackagedId,
              qty: '1.000',
              overridePrice: 14000,
              overrideReason: 'Reuse setelah restart',
              approvalToken: restartToken,
            },
          ],
          payments: [{ method: 'CASH', amount: 14000, tenderedAmount: 14000 }],
        })
        .expect(403);
      expect(postRestartCheckout.body.error.code).toBe('OVERRIDE_APPROVAL_REQUIRED');
    } finally {
      if (restartedApp) await restartedApp.close();
    }

    // -------------------------------------------------------------------------
    // 2. Parallel checkout concurrency: 2 concurrent checkouts using SAME token
    // -------------------------------------------------------------------------
    const raceApprovalRes = await request(app.getHttpServer())
      .post('/api/v1/auth/owner-approval')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .send({ ownerPin, productUnitId: unitPackagedId, finalUnitPrice: 14000 })
      .expect(200);
    const raceToken = raceApprovalRes.body.data.approvalToken as string;
    const raceDecoded = jwtService.decode<{ jti: string }>(raceToken);

    const [raceA, raceB] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/pos/sales')
        .set('Authorization', `Bearer ${cashierPosToken1}`)
        .set('X-Device-Id', deviceUuid1)
        .set('Idempotency-Key', randomUUID())
        .send({
          items: [
            {
              productUnitId: unitPackagedId,
              qty: '1.000',
              overridePrice: 14000,
              overrideReason: 'Parallel race A',
              approvalToken: raceToken,
            },
          ],
          payments: [{ method: 'CASH', amount: 14000, tenderedAmount: 14000 }],
        }),
      request(app.getHttpServer())
        .post('/api/v1/pos/sales')
        .set('Authorization', `Bearer ${cashierPosToken1}`)
        .set('X-Device-Id', deviceUuid1)
        .set('Idempotency-Key', randomUUID())
        .send({
          items: [
            {
              productUnitId: unitPackagedId,
              qty: '1.000',
              overridePrice: 14000,
              overrideReason: 'Parallel race B',
              approvalToken: raceToken,
            },
          ],
          payments: [{ method: 'CASH', amount: 14000, tenderedAmount: 14000 }],
        }),
    ]);

    expect([raceA.status, raceB.status].sort()).toEqual([201, 403]);
    const winner = raceA.status === 201 ? raceA : raceB;
    const loser = raceA.status === 403 ? raceA : raceB;
    expect(loser.body.error.code).toBe('OVERRIDE_APPROVAL_REQUIRED');

    const raceRows = await dbPool.query<{ jti: string; sale_id: string }>(
      `SELECT jti, sale_id FROM owner_approval_token_consumptions WHERE jti = $1`,
      [raceDecoded.jti],
    );
    expect(raceRows.rows).toHaveLength(1);
    expect(raceRows.rows[0].sale_id).toBe(winner.body.data.sale.id);

    // -------------------------------------------------------------------------
    // 3. Failed checkout rollback leaves zero inconsistent consumed-token state
    // -------------------------------------------------------------------------
    const rollbackApprovalRes = await request(app.getHttpServer())
      .post('/api/v1/auth/owner-approval')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .send({ ownerPin, productUnitId: unitPackagedId, finalUnitPrice: 14000 })
      .expect(200);
    const rollbackToken = rollbackApprovalRes.body.data.approvalToken as string;
    const rollbackDecoded = jwtService.decode<{ jti: string }>(rollbackToken);

    // Fail checkout AFTER token consumption inside tx via PAYMENT_AMOUNT_MISMATCH (422)
    const badPaymentCheckout = await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: unitPackagedId,
            qty: '1.000',
            overridePrice: 14000,
            overrideReason: 'Checkout gagal bayar',
            approvalToken: rollbackToken,
          },
        ],
        payments: [{ method: 'CASH', amount: 10000, tenderedAmount: 10000 }], // mismatch!
      })
      .expect(422);
    expect(badPaymentCheckout.body.error.code).toBe('PAYMENT_AMOUNT_MISMATCH');

    // Token MUST NOT remain consumed after rollback
    const afterMismatchRows = await dbPool.query<{ jti: string }>(
      `SELECT jti FROM owner_approval_token_consumptions WHERE jti = $1`,
      [rollbackDecoded.jti],
    );
    expect(afterMismatchRows.rows).toHaveLength(0);

    // Fail checkout via INSUFFICIENT_STOCK (409)
    const badStockCheckout = await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: unitPackagedId,
            qty: '999.000',
            overridePrice: 14000,
            overrideReason: 'Checkout gagal stok',
            approvalToken: rollbackToken,
          },
        ],
        payments: [{ method: 'CASH', amount: 14000 * 999, tenderedAmount: 14000 * 999 }],
      })
      .expect(409);
    expect(badStockCheckout.body.error.code).toBe('INSUFFICIENT_STOCK');

    const afterStockFailRows = await dbPool.query<{ jti: string }>(
      `SELECT jti FROM owner_approval_token_consumptions WHERE jti = $1`,
      [rollbackDecoded.jti],
    );
    expect(afterStockFailRows.rows).toHaveLength(0);

    // Subsequent valid checkout with the SAME token MUST now SUCCEED!
    const retryValidCheckout = await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: unitPackagedId,
            qty: '1.000',
            overridePrice: 14000,
            overrideReason: 'Checkout valid setelah rollback',
            approvalToken: rollbackToken,
          },
        ],
        payments: [{ method: 'CASH', amount: 14000, tenderedAmount: 14000 }],
      })
      .expect(201);

    const afterSuccessRows = await dbPool.query<{ jti: string; sale_id: string }>(
      `SELECT jti, sale_id FROM owner_approval_token_consumptions WHERE jti = $1`,
      [rollbackDecoded.jti],
    );
    expect(afterSuccessRows.rows).toHaveLength(1);
    expect(afterSuccessRows.rows[0].sale_id).toBe(retryValidCheckout.body.data.sale.id);

    // -------------------------------------------------------------------------
    // 4. OPEN-03 edge case: finalUnitPrice === cost EVEN WHEN discount <= 5%
    //    (e.g. sellPrice Rp 20,000, cost Rp 19,500 => Rp 19,500 is 2.5% <= 5%
    //     yet MUST require Owner approval; Rp 19,600 is 2.0% > cost => NO approval)
    // -------------------------------------------------------------------------
    const catRes = await request(app.getHttpServer())
      .get('/api/v1/categories')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const catId = catRes.body.data[0].id as string;

    const slimMarginProd = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'SLIM-MARGIN-1',
        name: 'Produk Margin Tipis',
        slug: 'produk-margin-tipis',
        categoryId: catId,
        stockMode: 'SHARED',
        stockPools: [{ name: 'Stok Utama', baseUnit: 'pcs', minStockQty: '1.000', targetStockQty: '10.000' }],
        units: [
          {
            stockPoolIndex: 0,
            name: 'Pcs',
            unitSymbol: 'pcs',
            deductionQty: '1.000',
            sellPrice: 20000,
            isDefaultWebUnit: true,
          },
        ],
      })
      .expect(201);
    const slimPoolId = slimMarginProd.body.data.stockPools[0].id as string;
    const slimUnitId = slimMarginProd.body.data.units[0].id as string;

    await request(app.getHttpServer())
      .post('/api/v1/inventory/opening-balance')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ stockPoolId: slimPoolId, qty: '10.000', unitCost: '19500.0000' })
      .expect(201);

    // Rp 19,600 (discount 2% <= 5% AND 19,600 > 19,500 cost) -> SUCCEEDS WITHOUT approval
    await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: slimUnitId,
            qty: '1.000',
            overridePrice: 19600,
            overrideReason: 'Diskon 2% masih di atas modal',
          },
        ],
        payments: [{ method: 'CASH', amount: 19600, tenderedAmount: 20000 }],
      })
      .expect(201);

    // Rp 19,500 (discount 2.5% <= 5%, BUT 19,500 === 19,500 cost) -> REJECTED WITHOUT approval!
    const atCostWithin5Pct = await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: slimUnitId,
            qty: '1.000',
            overridePrice: 19500,
            overrideReason: 'Harga pas modal meski diskon 2.5%',
          },
        ],
        payments: [{ method: 'CASH', amount: 19500, tenderedAmount: 20000 }],
      })
      .expect(403);
    expect(atCostWithin5Pct.body.error.code).toBe('OVERRIDE_APPROVAL_REQUIRED');

    // With Owner PIN approval, Rp 19,500 succeeds!
    const slimApproval = await request(app.getHttpServer())
      .post('/api/v1/auth/owner-approval')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .send({ ownerPin, productUnitId: slimUnitId, finalUnitPrice: 19500 })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken1}`)
      .set('X-Device-Id', deviceUuid1)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: slimUnitId,
            qty: '1.000',
            overridePrice: 19500,
            overrideReason: 'Disetujui Owner pas modal',
            approvalToken: slimApproval.body.data.approvalToken as string,
          },
        ],
        payments: [{ method: 'CASH', amount: 19500, tenderedAmount: 20000 }],
      })
      .expect(201);

    // -------------------------------------------------------------------------
    // 5. Cleanup of expired consumed token rows without touching active rows
    // -------------------------------------------------------------------------
    const expiredJti = randomUUID();
    const activeJti = randomUUID();
    const sampleRow = await dbPool.query<{
      approver_id: string;
      cashier_id: string;
      device_id: string;
    }>(
      `SELECT approver_id, cashier_id, device_id
       FROM owner_approval_token_consumptions
       WHERE jti = $1`,
      [restartDecoded.jti],
    );
    const ref = sampleRow.rows[0];

    await dbPool.query(
      `INSERT INTO owner_approval_token_consumptions
         (jti, approver_id, cashier_id, device_id, product_unit_id, final_unit_price, expires_at)
       VALUES
         ($1, $3, $4, $5, $6, 14000, NOW() - INTERVAL '2 hours'),
         ($2, $3, $4, $5, $6, 14000, NOW() + INTERVAL '5 minutes')`,
      [expiredJti, activeJti, ref.approver_id, ref.cashier_id, ref.device_id, unitPackagedId],
    );

    const ownerApprovalService = app.get(OwnerApprovalService);
    const deletedCount = await ownerApprovalService.cleanupExpiredConsumedTokens(3600);
    expect(deletedCount).toBe(1);

    const remainingCheck = await dbPool.query<{ jti: string }>(
      `SELECT jti FROM owner_approval_token_consumptions WHERE jti = ANY($1::uuid[])`,
      [[expiredJti, activeJti]],
    );
    expect(remainingCheck.rows.map((r) => r.jti)).toEqual([activeJti]);
  });
});
