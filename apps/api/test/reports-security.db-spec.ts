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
import { getTodayWitaDateString } from '../src/reports/reports.utils.js';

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

describe('Fase 6A — Reporting, HPP/MWA, Audit Log Viewer, CORS & Security (Real PG16)', () => {
  const baseUrl = resolveBaseDatabaseUrl();
  const adminUrl = withDatabaseName(baseUrl, 'postgres');
  const disposableDbName = `cahaya_maspul_rep_test_${randomBytes(4).toString('hex')}`;
  const disposableUrl = withDatabaseName(baseUrl, disposableDbName);

  const ownerPassword = 'OwnerReportPassword#2026';
  const cashierPassword = 'CashierReportPassword#2026';
  const deviceUuid = randomUUID();

  let adminPool: Pool;
  let app: INestApplication;
  let ownerToken: string;
  let cashierPosToken: string;

  let productId: string;
  let poolMainId: string;
  let unitBotolId: string;
  let unitKartonId: string;
  let poolSeparatePackId: string;
  let poolSeparateEcerId: string;
  let posSaleId: string;
  let posSaleItemBotolId: string;

  const previousEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: adminUrl, max: 2, connectionTimeoutMillis: 5_000 });
    await adminPool.query(`CREATE DATABASE "${disposableDbName}"`);
    await runMigrations(disposableUrl);

    await bootstrapInitialOwner(disposableUrl, {
      username: 'owner_rep',
      fullName: 'Owner Laporan',
      password: ownerPassword,
    });

    const testEnv: Record<string, string> = {
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      DATABASE_URL: disposableUrl,
      JWT_SECRET: 'reports_security_jwt_secret_minimum_32_characters_long',
      JWT_ACCESS_TTL_SECONDS: '900',
      REFRESH_TOKEN_TTL_DAYS: '14',
      LOGIN_RATE_LIMIT_TTL_SECONDS: '60',
      LOGIN_RATE_LIMIT_MAX: '500',
      S3_ENDPOINT: process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000',
      S3_REGION: process.env.S3_REGION ?? 'us-east-1',
      S3_ACCESS_KEY: process.env.S3_ACCESS_KEY ?? 'test_key',
      S3_SECRET_KEY: process.env.S3_SECRET_KEY ?? 'test_secret',
      S3_BUCKET: process.env.S3_BUCKET ?? 'cahaya-maspul-media',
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

    // Owner login
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'owner_rep', password: ownerPassword, clientType: 'WEB_ADMIN' })
      .expect(200);
    ownerToken = ownerLogin.body.data.accessToken as string;

    // Cashier + active POS device
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ username: 'kasir_rep', fullName: 'Kasir Laporan', password: cashierPassword })
      .expect(201);

    const pending = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        username: 'kasir_rep',
        password: cashierPassword,
        clientType: 'POS',
        deviceIdentifier: deviceUuid,
        deviceName: 'HP Laporan 1',
      })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/devices/${pending.body.data.device.id as string}/activate`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const upgraded = await request(app.getHttpServer())
      .post('/api/v1/auth/session/upgrade')
      .set('Authorization', `Bearer ${pending.body.data.accessToken as string}`)
      .set('X-Device-Id', deviceUuid)
      .expect(200);
    cashierPosToken = upgraded.body.data.accessToken as string;

    // Seed category & 2 products (SHARED multi-unit + SEPARATE pools)
    const cat = await request(app.getHttpServer())
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Sembako Laporan', slug: 'sembako-laporan' })
      .expect(201);

    const prodShared = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'MNYK-REP',
        name: 'Minyak Goreng Laporan',
        slug: 'minyak-goreng-laporan',
        categoryId: cat.body.data.id,
        stockMode: 'SHARED',
        stockPools: [{ name: 'Stok Utama', baseUnit: 'btl', minStockQty: '5.000', targetStockQty: '50.000' }],
        units: [
          {
            stockPoolIndex: 0,
            name: 'Botol 1L',
            unitSymbol: 'btl',
            deductionQty: '1.000',
            sellPrice: 20000,
            isDefaultWebUnit: true,
          },
          {
            stockPoolIndex: 0,
            name: 'Karton 12 Botol',
            unitSymbol: 'krt',
            deductionQty: '12.000',
            sellPrice: 230000,
          },
        ],
      })
      .expect(201);
    productId = prodShared.body.data.id as string;
    poolMainId = prodShared.body.data.stockPools[0].id as string;
    unitBotolId = prodShared.body.data.units[0].id as string;
    unitKartonId = prodShared.body.data.units[1].id as string;

    const prodSeparate = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'MI-SEP',
        name: 'Mi Instan Terpisah',
        slug: 'mi-instan-terpisah',
        categoryId: cat.body.data.id,
        stockMode: 'SEPARATE',
        stockPools: [
          { name: 'Pool Pack', baseUnit: 'pack', minStockQty: '2.000', targetStockQty: '10.000' },
          { name: 'Pool Eceran', baseUnit: 'pcs', minStockQty: '5.000', targetStockQty: '30.000' },
        ],
        units: [
          {
            stockPoolIndex: 0,
            name: 'Pack 5 pcs',
            unitSymbol: 'pck',
            deductionQty: '1.000',
            sellPrice: 15000,
            isDefaultWebUnit: true,
          },
          {
            stockPoolIndex: 1,
            name: 'Eceran',
            unitSymbol: 'pcs',
            deductionQty: '1.000',
            sellPrice: 3500,
          },
        ],
      })
      .expect(201);
    poolSeparatePackId = prodSeparate.body.data.stockPools[0].id as string;
    poolSeparateEcerId = prodSeparate.body.data.stockPools[1].id as string;

    // Opening balances:
    // poolMain: 100 btl @ 15,000
    // poolSeparatePack: 10 pack @ 12,000 (= 120,000)
    // poolSeparateEcer: 20 pcs @ 2,500 (= 50,000)
    await request(app.getHttpServer())
      .post('/api/v1/inventory/opening-balance')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ stockPoolId: poolMainId, qty: '100.000', unitCost: '15000.0000' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/inventory/opening-balance')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ stockPoolId: poolSeparatePackId, qty: '10.000', unitCost: '12000.0000' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/inventory/opening-balance')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ stockPoolId: poolSeparateEcerId, qty: '20.000', unitCost: '2500.0000' })
      .expect(201);

    // 1. POS Sale: 2 Botol (5% discount -> 19,000 each = 38,000, default 40,000, cost 30,000)
    //            + 1 Karton (230,000, cost 180,000)
    //    Total POS = 268,000, discount = 2,000, totalCost = 210,000
    //    Paid split: CASH 100,000 (tendered 100,000) + QRIS_MANUAL 168,000
    const saleRes = await request(app.getHttpServer())
      .post('/api/v1/pos/sales')
      .set('Authorization', `Bearer ${cashierPosToken}`)
      .set('X-Device-Id', deviceUuid)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [
          {
            productUnitId: unitBotolId,
            qty: '2.000',
            overridePrice: 19000,
            overrideReason: 'Diskon 5% pelanggan tetap',
          },
          {
            productUnitId: unitKartonId,
            qty: '1.000',
          },
        ],
        payments: [
          { method: 'CASH', amount: 100000, tenderedAmount: 100000 },
          { method: 'QRIS_MANUAL', amount: 168000, externalReference: 'QR-REP-01' },
        ],
      })
      .expect(201);
    posSaleId = saleRes.body.data.sale.id as string;
    const posReceiptNumber = saleRes.body.data.sale.receiptNumber as string;
    const saleItemsList = saleRes.body.data.items as Array<{ id: string; productUnitId: string }>;
    posSaleItemBotolId = saleItemsList.find((it) => it.productUnitId === unitBotolId)!.id;

    // 2. Partial return: 1 Botol GOOD_RESTOCK (refund 19,000 CASH, restocks 1 btl -> cost credit 15,000)
    await request(app.getHttpServer())
      .post(`/api/v1/pos/sales/${posSaleId}/returns`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        returnType: 'PARTIAL_RETURN',
        reason: 'Batal 1 botol masih tersegel',
        receiptNumber: posReceiptNumber,
        items: [
          {
            saleItemId: posSaleItemBotolId,
            qtyReturned: '1.000',
            restockCondition: 'GOOD_RESTOCK',
          },
        ],
        refundPayments: [{ method: 'CASH', amount: 19000 }],
      })
      .expect(201);

    // 3. Purchase to CHANGE current MWA cost of poolMain (verify HPP report uses historical snapshot, NOT new cost!)
    const purchase = await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        supplierName: 'Pemasok Harga Baru',
        items: [
          {
            productId,
            productUnitId: unitBotolId,
            stockPoolId: poolMainId,
            purchaseUnitLabel: 'Botol',
            qtyReceived: '13.000',
            baseQtyAdded: '13.000',
            lineTotalCost: 325000,
          },
        ],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/purchases/${purchase.body.data.id as string}/receive`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({})
      .expect(200);

    // 4. Web Order #1 (COMPLETED / selesai): 2 Botol (40,000) paid via BANK_TRANSFER
    const wo1 = await request(app.getHttpServer())
      .post('/api/v1/public/web-orders')
      .set('Idempotency-Key', randomUUID())
      .send({
        customerName: 'Pelanggan Selesai',
        customerPhone: '081234560001',
        items: [{ productUnitId: unitBotolId, qty: '2.000' }],
      })
      .expect(201);
    const wo1Id = wo1.body.data.order.id as string;

    for (const orderStatus of ['diproses', 'siap_diambil'] as const) {
      await request(app.getHttpServer())
        .patch(`/api/v1/web-orders/${wo1Id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('Idempotency-Key', randomUUID())
        .send({ orderStatus })
        .expect(200);
    }

    const wo1Pay = await request(app.getHttpServer())
      .post(`/api/v1/web-orders/${wo1Id}/payments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        direction: 'IN',
        method: 'BANK_TRANSFER',
        amount: 40000,
        status: 'COMPLETED',
        externalReference: 'TRF-WO-1',
      })
      .expect(201);
    expect(wo1Pay.body.data.payment.status).toBe('COMPLETED');

    await request(app.getHttpServer())
      .patch(`/api/v1/web-orders/${wo1Id}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ orderStatus: 'selesai' })
      .expect(200);

    // 5. Web Order #2 (diproses + PENDING payment) -> MUST NOT count as realized sales or received cash!
    const wo2 = await request(app.getHttpServer())
      .post('/api/v1/public/web-orders')
      .set('Idempotency-Key', randomUUID())
      .send({
        customerName: 'Pelanggan Pending',
        customerPhone: '081234560002',
        items: [{ productUnitId: unitBotolId, qty: '3.000' }],
      })
      .expect(201);
    const wo2Id = wo2.body.data.order.id as string;

    await request(app.getHttpServer())
      .patch(`/api/v1/web-orders/${wo2Id}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ orderStatus: 'diproses' })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/web-orders/${wo2Id}/payments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        direction: 'IN',
        method: 'BANK_TRANSFER',
        amount: 60000,
        status: 'PENDING',
        externalReference: 'TRF-PENDING-2',
      })
      .expect(201);
  });

  afterAll(async () => {
    if (app) await app.close();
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

  it('enforces Owner-only RBAC on all report, audit-log, and monitoring endpoints', async () => {
    const ownerEndpoints = [
      '/api/v1/reports/sales-summary',
      '/api/v1/reports/sales-by-product',
      '/api/v1/reports/sales-by-cashier',
      '/api/v1/reports/payments-cash-flow',
      '/api/v1/reports/hpp-gross-profit',
      '/api/v1/reports/inventory-valuation',
      '/api/v1/reports/reconciliation-status',
      '/api/v1/audit-logs',
      '/api/v1/health/monitoring',
    ];

    for (const path of ownerEndpoints) {
      await request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${cashierPosToken}`)
        .set('X-Device-Id', deviceUuid)
        .expect(403);
    }
  });

  it('returns accurate Sales Summary, Sales by Product (multi-unit), and Sales by Cashier in WITA', async () => {
    const todayWita = getTodayWitaDateString();

    const summaryRes = await request(app.getHttpServer())
      .get(`/api/v1/reports/sales-summary?from=${todayWita}&to=${todayWita}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const summary = summaryRes.body.data.summary;
    // POS netSales 268,000 + Web selesai 40,000 = 308,000; POS return 19,000 -> net after corrections 289,000
    // Web Order #2 (diproses, 60,000) MUST NOT be included!
    expect(summary.posTransactionCount).toBe(1);
    expect(summary.webCompletedOrderCount).toBe(1);
    expect(summary.discountTotal).toBe(2000);
    expect(summary.netSales).toBe(308000);
    expect(summary.returnAmount).toBe(19000);
    expect(summary.netSalesAfterCorrections).toBe(289000);

    const byProductRes = await request(app.getHttpServer())
      .get(`/api/v1/reports/sales-by-product?from=${todayWita}&to=${todayWita}&page=1&limit=10`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const prodItems = byProductRes.body.data.items as Array<{
      productUnitId: string;
      grossQty: string;
      returnedQty: string;
      netQty: string;
      netRevenue: number;
    }>;
    // Must keep Botol and Karton strictly separate!
    expect(prodItems.length).toBe(2);
    const botolRow = prodItems.find((i) => i.productUnitId === unitBotolId)!;
    const kartonRow = prodItems.find((i) => i.productUnitId === unitKartonId)!;
    // Botol: POS 2 + Web selesai 2 = 4.000 gross, 1.000 returned -> 3.000 net; rev: 38k + 40k - 19k = 59,000
    expect(botolRow.grossQty).toBe('4.000');
    expect(botolRow.returnedQty).toBe('1.000');
    expect(botolRow.netQty).toBe('3.000');
    expect(botolRow.netRevenue).toBe(59000);
    // Karton: POS 1 -> 230,000
    expect(kartonRow.grossQty).toBe('1.000');
    expect(kartonRow.netRevenue).toBe(230000);

    const byCashierRes = await request(app.getHttpServer())
      .get(`/api/v1/reports/sales-by-cashier?from=${todayWita}&to=${todayWita}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const cashierRow = byCashierRes.body.data.items[0];
    expect(cashierRow.username).toBe('kasir_rep');
    expect(cashierRow.transactionCount).toBe(1);
    expect(cashierRow.discountTotal).toBe(2000);
    expect(cashierRow.returnAmount).toBe(19000);
    expect(cashierRow.netSales).toBe(249000);
  });

  it('computes Payment Cash Flow strictly from payments ledger (excluding PENDING from received cash)', async () => {
    const todayWita = getTodayWitaDateString();
    const res = await request(app.getHttpServer())
      .get(`/api/v1/reports/payments-cash-flow?from=${todayWita}&to=${todayWita}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const summary = res.body.data.summary;
    // IN COMPLETED: CASH 100k + QRIS 168k + BANK_TRANSFER 40k = 308,000
    // OUT COMPLETED: CASH refund 19,000
    // PENDING IN: BANK_TRANSFER 60,000 (MUST NOT be added to totalInCompleted!)
    expect(summary.totalInCompleted).toBe(308000);
    expect(summary.totalOutCompleted).toBe(19000);
    expect(summary.netCashFlow).toBe(289000);
    expect(summary.totalInPending).toBe(60000);
  });

  it('computes HPP & Gross Profit using historical MWA snapshots (unaffected by later cost increase)', async () => {
    const todayWita = getTodayWitaDateString();
    const res = await request(app.getHttpServer())
      .get(`/api/v1/reports/hpp-gross-profit?from=${todayWita}&to=${todayWita}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    // POS: revenue 268k - return 19k = 249k; historical cost 210k - good restock credit 15k = 195k -> POS profit 54k
    expect(res.body.data.breakdown.pos.netRevenue).toBe(249000);
    expect(res.body.data.breakdown.pos.historicalCostBeforeReturns).toBe(210000);
    expect(res.body.data.breakdown.pos.goodRestockCostCredit).toBe(15000);
    expect(res.body.data.breakdown.pos.netHpp).toBe(195000);
    expect(res.body.data.breakdown.pos.grossProfit).toBe(54000);

    // Web Order #1 fulfilled AFTER purchase @ new MWA (16,300/btl * 2 = 32,600)
    // Pool after POS (100 - 14 + 1 = 87 @ 15,000) + purchase (13 @ 25,000) => 100 btl @ 16,300!
    // Web Order #2 (diproses) excluded!
    expect(res.body.data.breakdown.web.netRevenue).toBe(40000);
    expect(res.body.data.breakdown.web.historicalHpp).toBe(32600);
    expect(res.body.data.breakdown.web.grossProfit).toBe(7400);

    expect(res.body.data.summary.netRevenue).toBe(289000);
    expect(res.body.data.summary.totalHpp).toBe(227600);
    expect(res.body.data.summary.grossProfit).toBe(61400);
  });

  it('computes Inventory Valuation (SHARED & SEPARATE, reserved not counted as sold) and Reconciliation Status', async () => {
    const valRes = await request(app.getHttpServer())
      .get('/api/v1/reports/inventory-valuation?page=1&limit=20')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    // poolMain: 100 - 2 (wo1 fulfilled) = 98 on-hand (3 reserved by wo2, 95 available) @ 16,300 = 1,597,400
    // poolSeparatePack: 10 @ 12,000 = 120,000
    // poolSeparateEcer: 20 @ 2,500 = 50,000
    // Total = 1,767,400 (no double counting!)
    expect(valRes.body.data.totals.totalPools).toBe(3);
    expect(valRes.body.data.totals.totalEstimatedValue).toBe(1767400);

    const mainPoolRow = (valRes.body.data.items as Array<{ stockPoolId: string; onHandQty: string; reservedQty: string; availableQty: string }>).find(
      (p) => p.stockPoolId === poolMainId,
    )!;
    expect(mainPoolRow.onHandQty).toBe('98.000');
    expect(mainPoolRow.reservedQty).toBe('3.000');
    expect(mainPoolRow.availableQty).toBe('95.000');

    const recRes = await request(app.getHttpServer())
      .get('/api/v1/reports/reconciliation-status?runNow=true')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    expect(recRes.body.data.latestCheck.overallStatus).toBe('PASSED');
    expect(recRes.body.data.latestCheck.anomalousPools).toBe(0);
    expect(recRes.body.data.recentRuns.length).toBeGreaterThanOrEqual(1);
  });

  it('supports read-only Audit Log Viewer filtering/detail, CORS headers, and Owner monitoring', async () => {
    const auditRes = await request(app.getHttpServer())
      .get('/api/v1/audit-logs?action=STOCK_RECONCILIATION&page=1&limit=10')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    expect(auditRes.body.data.length).toBeGreaterThanOrEqual(1);
    const firstId = auditRes.body.data[0].id as string;

    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/audit-logs/${firstId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(detailRes.body.data.id).toBe(firstId);

    // No mutation endpoint on /audit-logs
    await request(app.getHttpServer())
      .delete(`/api/v1/audit-logs/${firstId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(404);

    // CORS allowlist & exposed headers
    const corsOk = await request(app.getHttpServer())
      .options('/api/v1/reports/sales-summary')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'Authorization,Idempotency-Key,X-Device-Id')
      .expect(204);
    expect(corsOk.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(corsOk.headers['access-control-allow-credentials']).toBe('true');

    // Disallowed origin must NOT receive Access-Control-Allow-Origin
    const corsDenied = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .set('Origin', 'https://evil.example.com')
      .expect(200);
    expect(corsDenied.headers['access-control-allow-origin']).toBeUndefined();

    // Owner monitoring endpoint works and exposes zero secrets
    const monRes = await request(app.getHttpServer())
      .get('/api/v1/health/monitoring')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(monRes.body.data.dependencies.database).toBe('up');
    const serialized = JSON.stringify(monRes.body);
    expect(serialized).not.toContain('JWT_SECRET');
    expect(serialized).not.toContain(ownerPassword);
  });
});
