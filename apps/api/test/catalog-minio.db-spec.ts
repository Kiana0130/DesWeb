import 'reflect-metadata';

import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  DeleteBucketCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { and, eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configureApp } from '../src/app.bootstrap.js';
import { AppCoreModule } from '../src/app-core.module.js';
import { bootstrapInitialOwner } from '../src/bootstrap/bootstrap-owner.service.js';
import { envSchema } from '../src/config/env.schema.js';
import { runMigrations } from '../src/database/migrator.js';
import * as schema from '../src/database/schema/index.js';
import { StorageService } from '../src/storage/storage.service.js';

function resolveLocalInfraEnv() {
  const apiEnvPath = resolve(import.meta.dirname, '../.env');
  if (existsSync(apiEnvPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(apiEnvPath);
  }
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const s3Endpoint = process.env.S3_ENDPOINT?.trim() || 'http://127.0.0.1:9000';
  const s3Region = process.env.S3_REGION?.trim() || 'us-east-1';
  const s3AccessKey = process.env.S3_ACCESS_KEY?.trim();
  const s3SecretKey = process.env.S3_SECRET_KEY?.trim();

  if (!databaseUrl || !s3AccessKey || !s3SecretKey) {
    throw new Error('DATABASE_URL, S3_ACCESS_KEY, and S3_SECRET_KEY are required in apps/api/.env');
  }
  return { databaseUrl, s3Endpoint, s3Region, s3AccessKey, s3SecretKey };
}

function withDatabaseName(baseUrl: string, databaseName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${databaseName}`;
  return parsed.toString();
}

async function emptyAndDeleteBucket(s3: S3Client, bucket: string): Promise<void> {
  try {
    let continuationToken: string | undefined;
    do {
      const listed = await s3.send(
        new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: continuationToken }),
      );
      for (const obj of listed.Contents ?? []) {
        if (obj.Key) {
          await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: obj.Key }));
        }
      }
      continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
    } while (continuationToken);
    await s3.send(new DeleteBucketCommand({ Bucket: bucket }));
  } catch {
    // Bucket might not have been created yet if setup failed early.
  }
}

describe('Tahap 7 — Catalog, Multi-Unit, Barcode/QR, Price History & Real MinIO (Real PG16 + MinIO)', () => {
  const infra = resolveLocalInfraEnv();
  const adminUrl = withDatabaseName(infra.databaseUrl, 'postgres');
  const suffix = randomBytes(4).toString('hex');
  const disposableDbName = `cahaya_maspul_cat_${suffix}`;
  const disposableUrl = withDatabaseName(infra.databaseUrl, disposableDbName);
  const testBucket = `cahaya-maspul-test-${suffix}`;

  const ownerPassword = 'OwnerCatalogPassword#2026';
  const cashierPassword = 'CashierCatalogPassword#2026';

  let adminPool: Pool;
  let dbPool: Pool;
  let db: NodePgDatabase<typeof schema>;
  let s3Raw: S3Client;
  let app: INestApplication;

  let ownerToken: string;
  let cashierPosToken: string;
  const cashierDeviceUuid = randomUUID();

  let catSembakoId: string;
  let catInactiveId: string;
  let sharedProductId: string;
  let sharedPoolId: string;
  let sharedUnitBksId: string;
  let separateProductId: string;
  let separatePoolKartonId: string;
  let separateUnitKartonId: string;

  const previousEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: adminUrl, max: 2, connectionTimeoutMillis: 5_000 });
    await adminPool.query(`CREATE DATABASE "${disposableDbName}"`);
    await runMigrations(disposableUrl);

    await bootstrapInitialOwner(disposableUrl, {
      username: 'owner_catalog',
      fullName: 'Owner Katalog',
      password: ownerPassword,
    });

    const testEnv: Record<string, string> = {
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      DATABASE_URL: disposableUrl,
      JWT_SECRET: 'catalog_minio_integration_test_jwt_secret_32chars_min',
      JWT_ACCESS_TTL_SECONDS: '900',
      REFRESH_TOKEN_TTL_DAYS: '14',
      LOGIN_RATE_LIMIT_TTL_SECONDS: '60',
      LOGIN_RATE_LIMIT_MAX: '200',
      S3_ENDPOINT: infra.s3Endpoint,
      S3_REGION: infra.s3Region,
      S3_ACCESS_KEY: infra.s3AccessKey,
      S3_SECRET_KEY: infra.s3SecretKey,
      S3_BUCKET: testBucket,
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
    db = drizzle(dbPool, { schema });

    s3Raw = new S3Client({
      endpoint: infra.s3Endpoint,
      region: infra.s3Region,
      forcePathStyle: true,
      credentials: {
        accessKeyId: infra.s3AccessKey,
        secretAccessKey: infra.s3SecretKey,
      },
    });

    // Login Owner
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'owner_catalog', password: ownerPassword, clientType: 'WEB_ADMIN' })
      .expect(200);
    ownerToken = ownerLogin.body.data.accessToken as string;

    // Create Cashier + active POS device
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ username: 'kasir_katalog', fullName: 'Kasir Katalog', password: cashierPassword })
      .expect(201);

    const posPending = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        username: 'kasir_katalog',
        password: cashierPassword,
        clientType: 'POS',
        deviceIdentifier: cashierDeviceUuid,
        deviceName: 'HP Kasir Katalog',
      })
      .expect(200);
    const devId = posPending.body.data.device.id as string;
    const pendingToken = posPending.body.data.accessToken as string;

    await request(app.getHttpServer())
      .post(`/api/v1/devices/${devId}/activate`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const upgraded = await request(app.getHttpServer())
      .post('/api/v1/auth/session/upgrade')
      .set('Authorization', `Bearer ${pendingToken}`)
      .set('X-Device-Id', cashierDeviceUuid)
      .expect(200);
    cashierPosToken = upgraded.body.data.accessToken as string;
  });

  afterAll(async () => {
    if (s3Raw) {
      await emptyAndDeleteBucket(s3Raw, testBucket);
      s3Raw.destroy();
    }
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

  it('manages categories: CRUD, duplicate slug rejection, sort_order, public active-only, Cashier read-only', async () => {
    // Cashier cannot create category
    const forbidden = await request(app.getHttpServer())
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${cashierPosToken}`)
      .set('X-Device-Id', cashierDeviceUuid)
      .send({ name: 'Unauthorized', slug: 'unauth-cat' })
      .expect(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN_ROLE');

    // Create 2 active + 1 inactive category
    const cat2 = await request(app.getHttpServer())
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Minuman Kemasan', slug: 'minuman', sortOrder: 2 })
      .expect(201);
    expect(cat2.body.data.slug).toBe('minuman');

    const cat1 = await request(app.getHttpServer())
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Sembako', slug: 'sembako', sortOrder: 1 })
      .expect(201);
    catSembakoId = cat1.body.data.id as string;

    const cat3 = await request(app.getHttpServer())
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Arsip Lama', slug: 'arsip-lama', sortOrder: 3, isActive: false })
      .expect(201);
    catInactiveId = cat3.body.data.id as string;

    // Duplicate slug rejected with 409 DUPLICATE_SLUG
    const dupSlug = await request(app.getHttpServer())
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Sembako Duplikat', slug: 'sembako' })
      .expect(409);
    expect(dupSlug.body.error.code).toBe('DUPLICATE_SLUG');

    // Update category
    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/categories/${catSembakoId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Sembako & Bahan Pokok', sortOrder: 0 })
      .expect(200);
    expect(updated.body.data.name).toBe('Sembako & Bahan Pokok');

    // Cashier POS_ACTIVE can read admin categories list
    const posList = await request(app.getHttpServer())
      .get('/api/v1/categories')
      .set('Authorization', `Bearer ${cashierPosToken}`)
      .set('X-Device-Id', cashierDeviceUuid)
      .expect(200);
    expect(posList.body.data.length).toBe(3);

    // Public only sees active categories sorted by sortOrder
    const pubCats = await request(app.getHttpServer()).get('/api/v1/public/categories').expect(200);
    const pubCatRows = pubCats.body.data as Array<{ slug: string }>;
    expect(pubCatRows.map((c) => c.slug)).toEqual(['sembako', 'minuman']);
  });

  it('creates SHARED and SEPARATE products atomically with zero initial stock, enforces unique SKU/slug, and serves public catalog filters/pagination', async () => {
    // Reject attempt to inject initial stock onHandQty via catalog DTO
    await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'INJ-001',
        name: 'Produk Inject',
        slug: 'produk-inject',
        categoryId: catSembakoId,
        stockMode: 'SHARED',
        stockPools: [{ name: 'Utama', baseUnit: 'pcs', onHandQty: '99.000' }],
        units: [{ name: 'Satuan', unitSymbol: 'pcs', deductionQty: '1.000', sellPrice: 5000 }],
      })
      .expect(400);

    // Create SHARED product (1 pool, 2 units: 1 web-visible default, 1 internal-only hidden on web)
    const sharedRes = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'MI-GRG-001',
        name: 'Mi Instan Goreng',
        slug: 'mi-instan-goreng',
        categoryId: catSembakoId,
        description: 'Mi goreng favorit keluarga.',
        stockMode: 'SHARED',
        isFeatured: true,
        stockPools: [
          { name: 'Stok Utama', baseUnit: 'bks', minStockQty: '10.000', targetStockQty: '50.000' },
        ],
        units: [
          {
            stockPoolIndex: 0,
            name: 'Bungkus',
            unitSymbol: 'bks',
            deductionQty: '1.000',
            sellPrice: 3500,
            originalPrice: 4000,
            isDefaultWebUnit: true,
            isWebVisible: true,
          },
          {
            stockPoolIndex: 0,
            name: 'Grosir Internal 10 bks',
            unitSymbol: 'ikat',
            deductionQty: '10.000',
            sellPrice: 33000,
            isDefaultWebUnit: false,
            isWebVisible: false,
          },
        ],
      })
      .expect(201);

    sharedProductId = sharedRes.body.data.id as string;
    sharedPoolId = sharedRes.body.data.stockPools[0].id as string;
    sharedUnitBksId = sharedRes.body.data.units[0].id as string;

    // Initial stock balances MUST ALWAYS be 0
    expect(sharedRes.body.data.stockPools[0]).toMatchObject({
      onHandQty: '0.000',
      reservedQty: '0.000',
      availableQty: '0.000',
      avgUnitCost: '0.0000',
      lastMovementSeq: 0,
    });

    // Create SEPARATE product (2 distinct pools)
    const separateRes = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'AIR-MN-001',
        name: 'Air Mineral 600ml',
        slug: 'air-mineral-600ml',
        categoryId: catSembakoId,
        stockMode: 'SEPARATE',
        isFeatured: false,
        stockPools: [
          { name: 'Stok Eceran', baseUnit: 'btl', minStockQty: '12.000', targetStockQty: '48.000' },
          { name: 'Stok Karton', baseUnit: 'dus', minStockQty: '2.000', targetStockQty: '10.000' },
        ],
        units: [
          {
            stockPoolIndex: 0,
            name: 'Botol 600ml',
            unitSymbol: 'btl',
            deductionQty: '1.000',
            sellPrice: 4000,
            isDefaultWebUnit: true,
            isWebVisible: true,
          },
          {
            stockPoolIndex: 1,
            name: 'Karton Isi 24',
            unitSymbol: 'dus',
            deductionQty: '1.000',
            sellPrice: 72000,
            isDefaultWebUnit: false,
            isWebVisible: true,
          },
        ],
      })
      .expect(201);

    separateProductId = separateRes.body.data.id as string;
    separatePoolKartonId = separateRes.body.data.stockPools[1].id as string;
    separateUnitKartonId = separateRes.body.data.units[1].id as string;
    expect(separateRes.body.data.stockPools).toHaveLength(2);
    expect(separateRes.body.data.stockPools[1].onHandQty).toBe('0.000');

    // Create inactive product (must NOT appear in public catalog)
    await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'NONAKTIF-001',
        name: 'Produk Nonaktif',
        slug: 'produk-nonaktif',
        categoryId: catSembakoId,
        stockMode: 'SHARED',
        isActive: false,
        stockPools: [{ name: 'Stok Utama', baseUnit: 'pcs' }],
        units: [{ name: 'Pcs', unitSymbol: 'pcs', deductionQty: '1.000', sellPrice: 2000 }],
      })
      .expect(201);

    // Duplicate SKU rejected
    const dupSku = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'MI-GRG-001',
        name: 'Mi Lain',
        slug: 'mi-lain',
        categoryId: catSembakoId,
        stockMode: 'SHARED',
        stockPools: [{ name: 'Utama', baseUnit: 'pcs' }],
        units: [{ name: 'Pcs', unitSymbol: 'pcs', deductionQty: '1.000', sellPrice: 3000 }],
      })
      .expect(409);
    expect(dupSku.body.error.code).toBe('DUPLICATE_CODE');

    // Duplicate slug rejected
    const dupSlug = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: 'MI-OTHER-002',
        name: 'Mi Slug Sama',
        slug: 'mi-instan-goreng',
        categoryId: catSembakoId,
        stockMode: 'SHARED',
        stockPools: [{ name: 'Utama', baseUnit: 'pcs' }],
        units: [{ name: 'Pcs', unitSymbol: 'pcs', deductionQty: '1.000', sellPrice: 3000 }],
      })
      .expect(409);
    expect(dupSlug.body.error.code).toBe('DUPLICATE_SLUG');

    // Simulate real stock on DB (on_hand=15, reserved=3 -> available=12.000) to verify public availability read
    await dbPool.query(
      `UPDATE stock_pools SET on_hand_qty = 15.000, reserved_qty = 3.000 WHERE id = $1`,
      [sharedPoolId],
    );

    // Public catalog: inactive product hidden, web-hidden unit excluded, availability computed
    const pubList = await request(app.getHttpServer())
      .get('/api/v1/public/products?sort=price_asc&page=1&limit=10')
      .expect(200);
    expect(pubList.body.meta.pagination.totalItems).toBe(2);
    const pubProdRows = pubList.body.data as Array<{ slug: string }>;
    expect(pubProdRows.map((p) => p.slug)).toEqual([
      'mi-instan-goreng',
      'air-mineral-600ml',
    ]);

    const miPublic = pubList.body.data[0];
    expect(miPublic.units).toHaveLength(1); // Grosir Internal (isWebVisible=false) hidden!
    expect(miPublic.units[0].availableBaseQty).toBe('12.000');
    expect(miPublic.units[0].inStock).toBe(true);

    // Search + featured filter + detail by slug + inactive detail returns 404
    const searchRes = await request(app.getHttpServer())
      .get('/api/v1/public/products?q=Mineral&featured=false')
      .expect(200);
    expect(searchRes.body.data).toHaveLength(1);
    expect(searchRes.body.data[0].slug).toBe('air-mineral-600ml');

    await request(app.getHttpServer()).get('/api/v1/public/products/mi-instan-goreng').expect(200);
    await request(app.getHttpServer()).get('/api/v1/public/products/produk-nonaktif').expect(404);

    // Category referenced by products cannot be hard-deleted (ON DELETE RESTRICT)
    await expect(
      dbPool.query(`DELETE FROM categories WHERE id = $1`, [catSembakoId]),
    ).rejects.toMatchObject({ code: '23503' });

    // Unused inactive category stays clean
    expect(catInactiveId).toBeTruthy();
  });

  it('enforces multi-unit composite FK, immutability of product/pool relation, price history with mandatory reason, and append-only trigger', async () => {
    // Reject cross-product stockPoolId (PostgreSQL composite FK fk_product_units_stock_pool_product!)
    await request(app.getHttpServer())
      .post(`/api/v1/products/${sharedProductId}/units`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        stockPoolId: separatePoolKartonId, // belongs to Air Mineral, NOT Mi Instan!
        name: 'Unit Silang',
        unitSymbol: 'dus',
        deductionQty: '1.000',
        sellPrice: 50000,
      })
      .expect(400);

    // Reject deductionQty <= 0, sellPrice <= 0, originalPrice <= sellPrice
    await request(app.getHttpServer())
      .post(`/api/v1/products/${sharedProductId}/units`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        stockPoolId: sharedPoolId,
        name: 'Zero Deduct',
        unitSymbol: 'bks',
        deductionQty: '0.000',
        sellPrice: 3500,
      })
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/v1/products/${sharedProductId}/units`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        stockPoolId: sharedPoolId,
        name: 'Bad Orig Price',
        unitSymbol: 'pack',
        deductionQty: '5.000',
        sellPrice: 17000,
        originalPrice: 16000,
      })
      .expect(400);

    // Reject duplicate isDefaultWebUnit=true on same product
    await request(app.getHttpServer())
      .post(`/api/v1/products/${sharedProductId}/units`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        stockPoolId: sharedPoolId,
        name: 'Second Default',
        unitSymbol: 'pack',
        deductionQty: '5.000',
        sellPrice: 17000,
        isDefaultWebUnit: true,
      })
      .expect(409);

    // Valid new unit on same product + pool succeeds
    const packUnitRes = await request(app.getHttpServer())
      .post(`/api/v1/products/${sharedProductId}/units`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        stockPoolId: sharedPoolId,
        name: 'Pack Isi 5',
        unitSymbol: 'pack',
        deductionQty: '5.000',
        sellPrice: 16500,
        originalPrice: 17500,
        isDefaultWebUnit: false,
        isWebVisible: true,
      })
      .expect(201);
    const packUnitId = packUnitRes.body.data.id as string;

    // Attempting to move unit to another stockPoolId/productId via PATCH is rejected by ValidationPipe
    await request(app.getHttpServer())
      .patch(`/api/v1/product-units/${packUnitId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ stockPoolId: separatePoolKartonId })
      .expect(400);

    // Changing price without reason is rejected
    await request(app.getHttpServer())
      .patch(`/api/v1/product-units/${packUnitId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ sellPrice: 17000, reason: '   ' })
      .expect(400);

    // Changing price WITH reason atomically updates unit + writes price_histories + audit_logs
    const pricePatch = await request(app.getHttpServer())
      .patch(`/api/v1/product-units/${packUnitId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sellPrice: 17000,
        originalPrice: 18500,
        reason: 'Kenaikan harga dari distributor resmi',
      })
      .expect(200);
    expect(pricePatch.body.data.sellPrice).toBe(17000);
    expect(pricePatch.body.data.originalPrice).toBe(18500);

    const historyRes = await request(app.getHttpServer())
      .get(`/api/v1/product-units/${packUnitId}/price-histories`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(historyRes.body.data).toHaveLength(1);
    expect(historyRes.body.data[0]).toMatchObject({
      oldSellPrice: 16500,
      newSellPrice: 17000,
      oldOriginalPrice: 17500,
      newOriginalPrice: 18500,
      reason: 'Kenaikan harga dari distributor resmi',
    });

    // Price histories are append-only at PostgreSQL level (UPDATE/DELETE blocked)
    const historyId = historyRes.body.data[0].id as string;
    await expect(
      dbPool.query(`UPDATE price_histories SET reason = 'tampered' WHERE id = $1`, [historyId]),
    ).rejects.toThrow(/append-only/i);
    await expect(
      dbPool.query(`DELETE FROM price_histories WHERE id = $1`, [historyId]),
    ).rejects.toThrow(/append-only/i);

    // Audit log recorded for price change
    const auditRows = await db
      .select()
      .from(schema.auditLogs)
      .where(
        and(
          eq(schema.auditLogs.entityId, packUnitId),
          eq(schema.auditLogs.action, 'PRODUCT_UNIT_PRICE_UPDATED'),
        ),
      );
    expect(auditRows).toHaveLength(1);
  });

  it('manages factory barcodes and internal QR codes, enforces global active uniqueness, soft-deactivates, and blocks Cashier writes', async () => {
    // Cashier cannot create product codes
    await request(app.getHttpServer())
      .post(`/api/v1/product-units/${sharedUnitBksId}/codes`)
      .set('Authorization', `Bearer ${cashierPosToken}`)
      .set('X-Device-Id', cashierDeviceUuid)
      .send({ codeType: 'FACTORY_BARCODE', code: '8991111111111' })
      .expect(403);

    // Create factory barcode
    const barcodeRes = await request(app.getHttpServer())
      .post(`/api/v1/product-units/${sharedUnitBksId}/codes`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ codeType: 'FACTORY_BARCODE', code: '8991234567890' })
      .expect(201);
    const barcodeId = barcodeRes.body.data.id as string;

    // Auto-generate internal QR
    const qrRes = await request(app.getHttpServer())
      .post(`/api/v1/product-units/${sharedUnitBksId}/codes`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ codeType: 'INTERNAL_QR' })
      .expect(201);
    expect(qrRes.body.data.code).toMatch(/^CMQR-[A-Z0-9_-]+$/);

    // Duplicate active barcode on another unit rejected with 409 DUPLICATE_CODE
    const dupCode = await request(app.getHttpServer())
      .post(`/api/v1/product-units/${separateUnitKartonId}/codes`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ codeType: 'FACTORY_BARCODE', code: '8991234567890' })
      .expect(409);
    expect(dupCode.body.error.code).toBe('DUPLICATE_CODE');

    // Cashier cannot deactivate code
    await request(app.getHttpServer())
      .delete(`/api/v1/product-codes/${barcodeId}`)
      .set('Authorization', `Bearer ${cashierPosToken}`)
      .set('X-Device-Id', cashierDeviceUuid)
      .expect(403);

    // Owner soft-deactivates code (row stays in DB with is_active = false)
    const deactivated = await request(app.getHttpServer())
      .delete(`/api/v1/product-codes/${barcodeId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(deactivated.body.data.isActive).toBe(false);

    // Active lookup does not match deactivated code
    const activeMatches = await db
      .select()
      .from(schema.productCodes)
      .where(
        and(eq(schema.productCodes.code, '8991234567890'), eq(schema.productCodes.isActive, true)),
      );
    expect(activeMatches).toHaveLength(0);

    // Deactivated code can now be re-registered on another unit
    const reRegistered = await request(app.getHttpServer())
      .post(`/api/v1/product-units/${separateUnitKartonId}/codes`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ codeType: 'FACTORY_BARCODE', code: '8991234567890' })
      .expect(201);
    expect(reRegistered.body.data.isActive).toBe(true);
  });

  it('handles real MinIO image upload (JPEG/PNG/WebP), rejects >5MB/spoofed/SVG/corrupt, strips EXIF, enforces private bucket + signed URL expiry, replaces & deletes cleanly', async () => {
    // 1. Prepare real JPEG with EXIF metadata
    const jpegWithExif = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 220, g: 40, b: 40 } },
    })
      .jpeg()
      .withMetadata({
        exif: {
          IFD0: {
            Make: 'SecretTestCamera',
            Model: 'GPS-Hidden-999',
          },
        },
      })
      .toBuffer();
    const origMeta = await sharp(jpegWithExif).metadata();
    expect(origMeta.exif).toBeDefined();

    // Upload JPEG -> 201
    const jpegUp = await request(app.getHttpServer())
      .post(`/api/v1/products/${sharedProductId}/image`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', jpegWithExif, { filename: 'my-secret-photo.jpg', contentType: 'image/jpeg' })
      .expect(201);

    const jpegSignedUrl = jpegUp.body.data.imageUrl as string;
    expect(jpegSignedUrl).toContain(testBucket);
    expect(jpegSignedUrl).not.toContain('my-secret-photo');

    // Verify DB stores ONLY stable object key, NOT signed URL or original filename
    const [dbAfterJpeg] = await db
      .select({ imageUrl: schema.products.imageUrl })
      .from(schema.products)
      .where(eq(schema.products.id, sharedProductId));
    const jpegKey = dbAfterJpeg.imageUrl!;
    expect(jpegKey).toMatch(new RegExp(`^products/${sharedProductId}/[0-9a-f-]+\\.jpg$`));
    expect(jpegKey).not.toContain('X-Amz-Signature');

    // Fetch signed URL -> HTTP 200 & verify EXIF stripped!
    const fetchedJpeg = await fetch(jpegSignedUrl);
    expect(fetchedJpeg.status).toBe(200);
    const downloadedBuf = Buffer.from(await fetchedJpeg.arrayBuffer());
    const cleanedMeta = await sharp(downloadedBuf).metadata();
    expect(cleanedMeta.format).toBe('jpeg');
    expect(cleanedMeta.exif).toBeUndefined();

    // Anonymous direct access to bucket/object without signature MUST be blocked (HTTP 403)
    const anonUrl = `${infra.s3Endpoint}/${testBucket}/${jpegKey}`;
    const anonRes = await fetch(anonUrl);
    expect(anonRes.status).toBe(403);

    // Signed URL expiry check (TTL = 1s)
    const storageService = app.get(StorageService);
    const shortSignedUrl = await storageService.getSignedObjectUrl(jpegKey, 1);
    expect(shortSignedUrl).not.toBeNull();
    const beforeExpire = await fetch(shortSignedUrl!);
    expect(beforeExpire.status).toBe(200);
    await new Promise((r) => setTimeout(r, 2_200));
    const afterExpire = await fetch(shortSignedUrl!);
    expect(afterExpire.status).toBe(403);

    // 2. Upload PNG -> replaces JPEG and cleans up old JPEG object in MinIO!
    const pngBuf = await sharp({
      create: { width: 32, height: 32, channels: 4, background: { r: 20, g: 160, b: 80, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const pngUp = await request(app.getHttpServer())
      .post(`/api/v1/products/${sharedProductId}/image`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', pngBuf, { filename: 'replace.png', contentType: 'image/png' })
      .expect(201);
    expect(pngUp.body.data.contentType).toBe('image/png');

    // Old JPEG object MUST be deleted from MinIO
    await expect(
      s3Raw.send(new HeadObjectCommand({ Bucket: testBucket, Key: jpegKey })),
    ).rejects.toThrow();

    const [dbAfterPng] = await db
      .select({ imageUrl: schema.products.imageUrl })
      .from(schema.products)
      .where(eq(schema.products.id, sharedProductId));
    const pngKey = dbAfterPng.imageUrl!;

    // 3. Upload WebP -> replaces PNG and cleans up old PNG object
    const webpBuf = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 40, g: 80, b: 220 } },
    })
      .webp()
      .toBuffer();

    const webpUp = await request(app.getHttpServer())
      .post(`/api/v1/products/${sharedProductId}/image`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', webpBuf, { filename: 'final.webp', contentType: 'image/webp' })
      .expect(201);
    expect(webpUp.body.data.contentType).toBe('image/webp');
    const fetchedWebp = await fetch(webpUp.body.data.imageUrl as string);
    expect(fetchedWebp.status).toBe(200);

    await expect(
      s3Raw.send(new HeadObjectCommand({ Bucket: testBucket, Key: pngKey })),
    ).rejects.toThrow();

    const [dbAfterWebp] = await db
      .select({ imageUrl: schema.products.imageUrl })
      .from(schema.products)
      .where(eq(schema.products.id, sharedProductId));
    const webpKey = dbAfterWebp.imageUrl!;

    // Verify public product detail returns signed URL
    const pubDetail = await request(app.getHttpServer())
      .get('/api/v1/public/products/mi-instan-goreng')
      .expect(200);
    expect(pubDetail.body.data.imageUrl).toContain('X-Amz-Signature');

    // 4. Reject > 5 MB file
    const oversizedBuf = Buffer.alloc(5 * 1024 * 1024 + 1024, 0x41);
    await request(app.getHttpServer())
      .post(`/api/v1/products/${sharedProductId}/image`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', oversizedBuf, { filename: 'too-big.jpg', contentType: 'image/jpeg' })
      .expect(413);

    // 5. Reject spoofed MIME (plain text masquerading as image/jpeg)
    await request(app.getHttpServer())
      .post(`/api/v1/products/${sharedProductId}/image`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('not really a jpeg file at all'), {
        filename: 'spoof.jpg',
        contentType: 'image/jpeg',
      })
      .expect(400);

    // 6. Reject SVG
    const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    await request(app.getHttpServer())
      .post(`/api/v1/products/${sharedProductId}/image`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', svgBuf, { filename: 'xss.svg', contentType: 'image/svg+xml' })
      .expect(400);

    // 7. Reject corrupt JPEG (valid magic header + truncated/corrupt bytes)
    const corruptJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x02]);
    await request(app.getHttpServer())
      .post(`/api/v1/products/${sharedProductId}/image`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', corruptJpeg, { filename: 'corrupt.jpg', contentType: 'image/jpeg' })
      .expect(400);

    // 8. Delete image -> clears DB image_url + removes object from MinIO + audit log
    const delRes = await request(app.getHttpServer())
      .delete(`/api/v1/products/${sharedProductId}/image`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(delRes.body.data).toMatchObject({
      productId: sharedProductId,
      deleted: true,
      storageDeleted: true,
      imageUrl: null,
    });

    const [dbAfterDel] = await db
      .select({ imageUrl: schema.products.imageUrl })
      .from(schema.products)
      .where(eq(schema.products.id, sharedProductId));
    expect(dbAfterDel.imageUrl).toBeNull();

    await expect(
      s3Raw.send(new HeadObjectCommand({ Bucket: testBucket, Key: webpKey })),
    ).rejects.toThrow();

    // Ensure separateProductId was created and stays intact
    expect(separateProductId).toBeTruthy();
  });
});
