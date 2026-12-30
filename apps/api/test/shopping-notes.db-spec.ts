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
  if (!url) {
    throw new Error('DATABASE_URL is required to run shopping-notes DB test');
  }
  return url;
}

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

describe('Shopping Notes (Daftar Belanja Kulakan) — Real PostgreSQL 16', () => {
  const baseUrl = resolveBaseDatabaseUrl();
  const testDbName = `cahaya_maspul_shopnotes_${randomBytes(4).toString('hex')}`;
  const testDbUrl = buildDbUrl(baseUrl, testDbName);
  const previousEnv: Record<string, string | undefined> = {};

  let adminPool: Pool;
  let app: INestApplication;
  let ownerToken: string;
  let cashierToken: string;
  let cashierDeviceUuid: string;

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: buildDbUrl(baseUrl, 'postgres'), max: 2 });
    await adminPool.query(`CREATE DATABASE "${testDbName}"`);
    await runMigrations(testDbUrl);

    await bootstrapInitialOwner(testDbUrl, {
      username: 'owner_shop',
      fullName: 'Ibu Owner',
      password: 'OwnerPassword2026!',
    });

    for (const [k, v] of Object.entries({
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '3000',
      DATABASE_URL: testDbUrl,
      CORS_ORIGINS: 'http://localhost:5173',
      JWT_SECRET: 'test_jwt_secret_shopping_notes_at_least_32_chars_long',
      S3_ENDPOINT: 'http://127.0.0.1:9000',
      S3_ACCESS_KEY: 'cahaya_maspul_minio',
      S3_SECRET_KEY: 'cahaya_maspul_minio_local_pw_2026',
      S3_BUCKET: 'cahaya-maspul-media',
    })) {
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

    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'owner_shop', password: 'OwnerPassword2026!', clientType: 'WEB_ADMIN' })
      .expect(200);
    ownerToken = ownerLogin.body.data.accessToken as string;

    // Create Cashier & activate POS device
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        username: 'kasir_shop',
        fullName: 'Kasir Keluarga',
        password: 'KasirPassword2026!',
      })
      .expect(201);

    cashierDeviceUuid = randomUUID();
    const pendingLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        username: 'kasir_shop',
        password: 'KasirPassword2026!',
        clientType: 'POS',
        deviceIdentifier: cashierDeviceUuid,
        deviceName: 'HP Kasir',
        osVersion: 'Android 13',
        appVersion: '1.2.0',
      })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/devices/${pendingLogin.body.data.device.id as string}/activate`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const activeLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        username: 'kasir_shop',
        password: 'KasirPassword2026!',
        clientType: 'POS',
        deviceIdentifier: cashierDeviceUuid,
        deviceName: 'HP Kasir',
        osVersion: 'Android 13',
        appVersion: '1.2.0',
      })
      .expect(200);
    cashierToken = activeLogin.body.data.accessToken as string;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (adminPool) {
      await adminPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [testDbName],
      );
      await adminPool.query(`DROP DATABASE IF EXISTS "${testDbName}"`);
      await adminPool.end();
    }
    for (const [k, v] of Object.entries(previousEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('allows CASHIER & OWNER to create/list/check restock notes, and restricts delete/clear-bought to OWNER only', async () => {
    // Cashier notes an item for Bengalon
    const createdByCashier = await request(app.getHttpServer())
      .post('/api/v1/shopping-notes')
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('X-Device-Id', cashierDeviceUuid)
      .send({
        itemName: 'Telur Ayam',
        qtyLabel: '20 rak',
        sourceChannel: 'BENGALON',
        supplierOrNote: 'Cari yang ukuran sedang',
      })
      .expect(201);

    const noteId = createdByCashier.body.data.id as string;
    expect(createdByCashier.body.data.createdByName).toBe('Kasir Keluarga');
    expect(createdByCashier.body.data.isBought).toBe(false);

    // Owner adds an item for Sales/Agent
    await request(app.getHttpServer())
      .post('/api/v1/shopping-notes')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        itemName: 'Thinwall 650ml',
        qtyLabel: '5 pack',
        sourceChannel: 'SALES_AGENT',
        supplierOrNote: 'Sales Pak Budi',
      })
      .expect(201);

    // Filter by sourceChannel=BENGALON
    const bengalonList = await request(app.getHttpServer())
      .get('/api/v1/shopping-notes?sourceChannel=BENGALON')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(bengalonList.body.data).toHaveLength(1);
    expect(bengalonList.body.data[0].itemName).toBe('Telur Ayam');

    // Cashier toggles isBought=true while shopping
    const checked = await request(app.getHttpServer())
      .patch(`/api/v1/shopping-notes/${noteId}`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('X-Device-Id', cashierDeviceUuid)
      .send({ isBought: true })
      .expect(200);
    expect(checked.body.data.isBought).toBe(true);
    expect(checked.body.data.checkedByName).toBe('Kasir Keluarga');

    // Cashier MUST NOT delete or clear-bought (403 FORBIDDEN_ROLE)
    await request(app.getHttpServer())
      .delete(`/api/v1/shopping-notes/${noteId}`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('X-Device-Id', cashierDeviceUuid)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/shopping-notes/clear-bought')
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('X-Device-Id', cashierDeviceUuid)
      .expect(403);

    // Owner clears bought items cleanly
    const cleared = await request(app.getHttpServer())
      .post('/api/v1/shopping-notes/clear-bought')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(cleared.body.data.deletedCount).toBe(1);

    const remaining = await request(app.getHttpServer())
      .get('/api/v1/shopping-notes')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(remaining.body.data).toHaveLength(1);
    expect(remaining.body.data[0].itemName).toBe('Thinwall 650ml');
  });
});
