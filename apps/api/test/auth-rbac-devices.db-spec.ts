import 'reflect-metadata';

import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Controller, Get, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configureApp } from '../src/app.bootstrap.js';
import { AppCoreModule } from '../src/app-core.module.js';
import { bootstrapInitialOwner } from '../src/bootstrap/bootstrap-owner.service.js';
import { envSchema } from '../src/config/env.schema.js';
import {
  CurrentUser,
  RequireActiveDevice,
  Roles,
  TokenScopes,
} from '../src/common/auth/auth.decorators.js';
import { type AuthenticatedUser, REFRESH_COOKIE_NAME } from '../src/common/auth/auth.types.js';
import { runMigrations } from '../src/database/migrator.js';
import * as schema from '../src/database/schema/index.js';

/**
 * Test-only POS probe controller mounted exclusively in this E2E/integration test
 * to verify POS_PENDING rejection and DeviceGuard live status enforcement without
 * implementing Phase 2 POS endpoints.
 */
@Controller('pos/__guard-probe')
class PosGuardProbeController {
  @Get()
  @Roles('OWNER', 'CASHIER')
  @TokenScopes('POS_ACTIVE')
  @RequireActiveDevice()
  probe(@CurrentUser() user: AuthenticatedUser) {
    return { ok: true, userId: user.userId, deviceId: user.deviceId, role: user.role };
  }
}

function resolveBaseDatabaseUrl(): string {
  const apiEnvPath = resolve(import.meta.dirname, '../.env');
  if (existsSync(apiEnvPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(apiEnvPath);
  }
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('DATABASE_URL is required to run Tahap 6 tests');
  }
  return url;
}

function withDatabaseName(baseUrl: string, databaseName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${databaseName}`;
  return parsed.toString();
}

function extractRefreshCookie(setCookieHeader: string[] | string | undefined): string | null {
  const cookies = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  for (const cookie of cookies) {
    if (cookie.startsWith(`${REFRESH_COOKIE_NAME}=`)) {
      return cookie.split(';')[0] ?? null;
    }
  }
  return null;
}

describe('Tahap 6 — Auth, RBAC, Users, Settings & Device Enrollment (Real PostgreSQL 16)', () => {
  const baseUrl = resolveBaseDatabaseUrl();
  const adminUrl = withDatabaseName(baseUrl, 'postgres');
  const disposableDbName = `cahaya_maspul_auth_${randomBytes(4).toString('hex')}`;
  const disposableUrl = withDatabaseName(baseUrl, disposableDbName);

  const ownerPassword = 'OwnerSecretPassword#2026';
  const cashierPassword = 'CashierSecretPassword#2026';

  let adminPool: Pool;
  let dbPool: Pool;
  let db: NodePgDatabase<typeof schema>;
  let app: INestApplication;

  let ownerAccessToken: string;
  let ownerRefreshCookie: string;
  let cashierId: string;

  const previousEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: adminUrl, max: 2, connectionTimeoutMillis: 5_000 });
    await adminPool.query(`CREATE DATABASE "${disposableDbName}"`);
    await runMigrations(disposableUrl);

    await bootstrapInitialOwner(disposableUrl, {
      username: 'owner_utama',
      fullName: 'Pemilik Utama',
      password: ownerPassword,
    });

    const testEnv: Record<string, string> = {
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      DATABASE_URL: disposableUrl,
      JWT_SECRET: 'integration_test_jwt_secret_at_least_32_characters_long',
      JWT_ACCESS_TTL_SECONDS: '900',
      REFRESH_TOKEN_TTL_DAYS: '14',
      LOGIN_RATE_LIMIT_TTL_SECONDS: '60',
      LOGIN_RATE_LIMIT_MAX: '200',
      S3_ENDPOINT: 'http://127.0.0.1:9000',
      S3_REGION: 'us-east-1',
      S3_ACCESS_KEY: 'test_access',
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
      controllers: [PosGuardProbeController],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    dbPool = new Pool({ connectionString: disposableUrl, max: 5, connectionTimeoutMillis: 5_000 });
    db = drizzle(dbPool, { schema });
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

  it('has no public Owner registration endpoint and rejects private routes without JWT', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ username: 'hacker', password: 'Password#123' })
      .expect(404);

    const usersRes = await request(app.getHttpServer()).get('/api/v1/users').expect(401);
    expect(usersRes.body.error.code).toBe('UNAUTHORIZED');
  });

  it('authenticates OWNER on WEB_ADMIN with HttpOnly cookie, rejects wrong password, invalid/expired JWT', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        username: 'owner_utama',
        password: 'WrongPassword#2026',
        clientType: 'WEB_ADMIN',
      })
      .expect(401);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        username: 'owner_utama',
        password: ownerPassword,
        clientType: 'WEB_ADMIN',
      })
      .expect(200);

    expect(loginRes.body.data.tokenScope).toBe('WEB_ADMIN');
    expect(loginRes.body.data.expiresInSeconds).toBe(900);
    expect(loginRes.body.data.refreshToken).toBeUndefined(); // stored in cookie, not body
    ownerAccessToken = loginRes.body.data.accessToken as string;

    const setCookie = loginRes.headers['set-cookie'];
    const rawCookie = extractRefreshCookie(setCookie);
    expect(rawCookie).not.toBeNull();
    expect(String(setCookie)).toContain('HttpOnly');
    expect(String(setCookie)).toContain('SameSite=Lax');
    expect(String(setCookie)).toContain('Path=/api/v1/auth');
    ownerRefreshCookie = rawCookie!;

    // Invalid JWT signature rejected
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token')
      .expect(401);

    // Expired JWT rejected with TOKEN_EXPIRED
    const jwtService = app.get(JwtService);
    const expiredJwt = await jwtService.signAsync(
      {
        sub: loginRes.body.data.user.id,
        role: 'OWNER',
        tokenScope: 'WEB_ADMIN',
        jti: randomUUID(),
      },
      { expiresIn: -10 },
    );
    const expiredRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredJwt}`)
      .expect(401);
    expect(expiredRes.body.error.code).toBe('TOKEN_EXPIRED');

    // WEB_ADMIN cannot call POS_PENDING session/upgrade
    const wrongScopeRes = await request(app.getHttpServer())
      .post('/api/v1/auth/session/upgrade')
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(403);
    expect(wrongScopeRes.body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('allows OWNER to manage Cashiers, prevents creating OWNER or promoting role, and rejects Cashier on WEB_ADMIN', async () => {
    // Attempt to inject role='OWNER' rejected by ValidationPipe forbidNonWhitelisted
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .send({
        username: 'kasir_injected',
        fullName: 'Injected',
        password: cashierPassword,
        role: 'OWNER',
      })
      .expect(400);

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .send({
        username: 'kasir_budi',
        fullName: 'Budi Keluarga',
        password: cashierPassword,
      })
      .expect(201);

    cashierId = createRes.body.data.id as string;
    expect(createRes.body.data.role).toBe('CASHIER');
    expect(createRes.body.data.passwordHash).toBeUndefined();

    // Duplicate username rejected 409 DUPLICATE_USERNAME
    const dupRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .send({
        username: 'kasir_budi',
        fullName: 'Duplikat',
        password: cashierPassword,
      })
      .expect(409);
    expect(dupRes.body.error.code).toBe('DUPLICATE_USERNAME');

    // Cashier CANNOT login to WEB_ADMIN
    const cashierWebRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        username: 'kasir_budi',
        password: cashierPassword,
        clientType: 'WEB_ADMIN',
      })
      .expect(403);
    expect(cashierWebRes.body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('handles full POS device lifecycle: PENDING enrollment -> restricted POS_PENDING -> Owner activate -> session/upgrade -> POS_ACTIVE -> RBAC -> revoke', async () => {
    const deviceUuid = randomUUID();

    // 1. First POS login enrolls device as PENDING with POS_PENDING JWT (no refreshToken)
    const pendingLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        username: 'kasir_budi',
        password: cashierPassword,
        clientType: 'POS',
        deviceIdentifier: deviceUuid,
        deviceName: 'HP Kasir Budi',
        osVersion: 'Android 14',
        appVersion: '1.0.0',
      })
      .expect(200);

    expect(pendingLogin.body.data.tokenScope).toBe('POS_PENDING');
    expect(pendingLogin.body.data.refreshToken).toBeUndefined();
    expect(pendingLogin.body.data.device.status).toBe('PENDING');
    const pendingToken = pendingLogin.body.data.accessToken as string;
    const deviceDbId = pendingLogin.body.data.device.id as string;

    // 2. POS_PENDING can poll GET /auth/me
    const mePending = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${pendingToken}`)
      .expect(200);
    expect(mePending.body.data.device.status).toBe('PENDING');

    // 3. POS_PENDING is blocked from POS endpoints & Owner endpoints (403 DEVICE_NOT_ACTIVE)
    const blockedPos = await request(app.getHttpServer())
      .get('/api/v1/pos/__guard-probe')
      .set('Authorization', `Bearer ${pendingToken}`)
      .set('X-Device-Id', deviceUuid)
      .expect(403);
    expect(blockedPos.body.error.code).toBe('DEVICE_NOT_ACTIVE');

    const blockedUpgrade = await request(app.getHttpServer())
      .post('/api/v1/auth/session/upgrade')
      .set('Authorization', `Bearer ${pendingToken}`)
      .set('X-Device-Id', deviceUuid)
      .expect(403);
    expect(blockedUpgrade.body.error.code).toBe('DEVICE_NOT_ACTIVE');

    // 4. Owner activates device on Website Admin
    const activateRes = await request(app.getHttpServer())
      .post(`/api/v1/devices/${deviceDbId}/activate`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(200);
    expect(activateRes.body.data.status).toBe('ACTIVE');

    // 5. POS upgrades session -> receives POS_ACTIVE JWT + bound refresh token
    const upgradeRes = await request(app.getHttpServer())
      .post('/api/v1/auth/session/upgrade')
      .set('Authorization', `Bearer ${pendingToken}`)
      .set('X-Device-Id', deviceUuid)
      .expect(200);

    expect(upgradeRes.body.data.tokenScope).toBe('POS_ACTIVE');
    expect(upgradeRes.body.data.refreshToken).toBeTruthy();
    const posActiveToken = upgradeRes.body.data.accessToken as string;
    const posRefreshToken = upgradeRes.body.data.refreshToken as string;

    // 6. POS_ACTIVE with matching X-Device-Id accesses POS endpoint
    const posOk = await request(app.getHttpServer())
      .get('/api/v1/pos/__guard-probe')
      .set('Authorization', `Bearer ${posActiveToken}`)
      .set('X-Device-Id', deviceUuid)
      .expect(200);
    expect(posOk.body.ok).toBe(true);

    // 7. Spoofed/mismatched X-Device-Id rejected
    await request(app.getHttpServer())
      .get('/api/v1/pos/__guard-probe')
      .set('Authorization', `Bearer ${posActiveToken}`)
      .set('X-Device-Id', randomUUID())
      .expect(403);

    // 8. Cashier POS_ACTIVE is rejected on Owner endpoints (403 FORBIDDEN_ROLE)
    for (const ownerEndpoint of ['/api/v1/users', '/api/v1/devices', '/api/v1/settings']) {
      const res = await request(app.getHttpServer())
        .get(ownerEndpoint)
        .set('Authorization', `Bearer ${posActiveToken}`)
        .set('X-Device-Id', deviceUuid)
        .expect(403);
      expect(res.body.error.code).toBe('FORBIDDEN_ROLE');
    }

    // 9. Owner revokes device -> immediate lockout even with non-expired JWT + refresh token revoked
    await request(app.getHttpServer())
      .post(`/api/v1/devices/${deviceDbId}/revoke`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(200);

    const revokedProbe = await request(app.getHttpServer())
      .get('/api/v1/pos/__guard-probe')
      .set('Authorization', `Bearer ${posActiveToken}`)
      .set('X-Device-Id', deviceUuid)
      .expect(403);
    expect(revokedProbe.body.error.code).toBe('DEVICE_REVOKED');

    const revokedRefresh = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('X-Device-Id', deviceUuid)
      .send({ refreshToken: posRefreshToken })
      .expect(401);
    expect(revokedRefresh.body.error.code).toBe('UNAUTHORIZED');

    const revokedLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        username: 'kasir_budi',
        password: cashierPassword,
        clientType: 'POS',
        deviceIdentifier: deviceUuid,
        deviceName: 'HP Kasir Budi',
      })
      .expect(403);
    expect(revokedLogin.body.error.code).toBe('DEVICE_REVOKED');
  });

  it('rotates refresh tokens atomically, detects reuse (revoking descendant chain), prevents concurrent double-refresh, and revokes on logout', async () => {
    // 1. Rotate WEB_ADMIN cookie token
    const refresh1 = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', ownerRefreshCookie)
      .expect(200);
    const cookie2 = extractRefreshCookie(refresh1.headers['set-cookie']);
    expect(cookie2).not.toBeNull();
    expect(cookie2).not.toBe(ownerRefreshCookie);

    // 2. Concurrent parallel refresh using cookie2 -> strictly 1 succeeds!
    const parallelRefreshes = await Promise.all([
      request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', cookie2!),
      request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', cookie2!),
      request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', cookie2!),
    ]);
    const okCount = parallelRefreshes.filter((r) => r.status === 200).length;
    const failCount = parallelRefreshes.filter((r) => r.status === 401).length;
    expect(okCount).toBe(1);
    expect(failCount).toBe(2);

    // Note: because parallel requests triggered reuse detection on cookie2, its descendant chain was revoked!
    const reuseAudits = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.action, 'REFRESH_TOKEN_REUSE_DETECTED'));
    expect(reuseAudits.length).toBeGreaterThanOrEqual(1);

    // Fresh login + explicit sequential reuse detection test
    const freshLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'owner_utama', password: ownerPassword, clientType: 'WEB_ADMIN' })
      .expect(200);
    const t1Cookie = extractRefreshCookie(freshLogin.headers['set-cookie'])!;
    const freshAccess = freshLogin.body.data.accessToken as string;

    const r2 = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', t1Cookie)
      .expect(200);
    const t2Cookie = extractRefreshCookie(r2.headers['set-cookie'])!;

    // Replay old t1 -> triggers reuse detection & revokes t2!
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', t1Cookie)
      .expect(401);

    // Now even t2 MUST fail because entire chain was revoked
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', t2Cookie)
      .expect(401);

    // Logout revokes token
    const logoutLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'owner_utama', password: ownerPassword, clientType: 'WEB_ADMIN' })
      .expect(200);
    const logoutCookie = extractRefreshCookie(logoutLogin.headers['set-cookie'])!;
    ownerAccessToken = logoutLogin.body.data.accessToken as string;

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${freshAccess}`)
      .set('Cookie', logoutCookie)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', logoutCookie)
      .expect(401);
  });

  it('enforces max 5 active POS devices under parallel activations and blocks lowering quota below active count', async () => {
    // Enroll 8 PENDING devices
    const pendingDeviceIds: string[] = [];
    for (let i = 1; i <= 8; i++) {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          username: 'kasir_budi',
          password: cashierPassword,
          clientType: 'POS',
          deviceIdentifier: randomUUID(),
          deviceName: `HP Quota Test ${i}`,
        })
        .expect(200);
      pendingDeviceIds.push(res.body.data.device.id as string);
    }

    // Activate all 8 in parallel against default quota = 5
    const results = await Promise.all(
      pendingDeviceIds.map((id) =>
        request(app.getHttpServer())
          .post(`/api/v1/devices/${id}/activate`)
          .set('Authorization', `Bearer ${ownerAccessToken}`),
      ),
    );

    const activated = results.filter((r) => r.status === 200);
    const limitReached = results.filter(
      (r) => r.status === 409 && r.body.error.code === 'DEVICE_LIMIT_REACHED',
    );

    expect(activated).toHaveLength(5);
    expect(limitReached).toHaveLength(3);

    // Verify DB has EXACTLY 5 ACTIVE devices
    const listRes = await request(app.getHttpServer())
      .get('/api/v1/devices')
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(200);
    expect(listRes.body.data.quota).toEqual({
      activeCount: 5,
      maxActivePosDevices: 5,
    });

    // Lowering quota below 5 MUST be rejected
    const lowerRes = await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .send({ maxActivePosDevices: 4 })
      .expect(409);
    expect(lowerRes.body.error.code).toBe('DEVICE_LIMIT_REACHED');

    // Raising quota to 6 succeeds and keeps OPEN-02/OPEN-03 NULL
    const raiseRes = await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .send({ maxActivePosDevices: 6, address: 'Kaliorang' })
      .expect(200);
    expect(raiseRes.body.data.maxActivePosDevices).toBe(6);
    expect(raiseRes.body.data.priceOverridePolicyMode).toBe('OWNER_PIN');
    expect(raiseRes.body.data.maxCashierDiscountPct).toBe('5.00');
    expect(raiseRes.body.data.maxCashierDiscountAmount).toBeNull();
  });

  it('deactivating a Cashier revokes all active refresh tokens and blocks both login and refresh', async () => {
    // Login on one of the active devices? Better: revoke/reset user directly after verifying active token
    const devUuid = randomUUID();
    const enroll = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        username: 'kasir_budi',
        password: cashierPassword,
        clientType: 'POS',
        deviceIdentifier: devUuid,
        deviceName: 'HP Deactivate Test',
      })
      .expect(200);
    const devId = enroll.body.data.device.id as string;
    const pToken = enroll.body.data.accessToken as string;

    await request(app.getHttpServer())
      .post(`/api/v1/devices/${devId}/activate`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(200);

    const upgraded = await request(app.getHttpServer())
      .post('/api/v1/auth/session/upgrade')
      .set('Authorization', `Bearer ${pToken}`)
      .set('X-Device-Id', devUuid)
      .expect(200);
    const activeToken = upgraded.body.data.accessToken as string;
    const activeRefresh = upgraded.body.data.refreshToken as string;

    // Owner deactivates kasir_budi
    await request(app.getHttpServer())
      .patch(`/api/v1/users/${cashierId}`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .send({ isActive: false })
      .expect(200);

    // Existing JWT immediately rejected
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${activeToken}`)
      .expect(401);

    // Refresh token revoked
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('X-Device-Id', devUuid)
      .send({ refreshToken: activeRefresh })
      .expect(401);

    // Login rejected
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        username: 'kasir_budi',
        password: cashierPassword,
        clientType: 'POS',
        deviceIdentifier: devUuid,
        deviceName: 'HP Deactivate Test',
      })
      .expect(401);
  });

  it('enforces configurable rate limiting (429 RATE_LIMITED) on POST /api/v1/auth/login', async () => {
    const prevMax = process.env.LOGIN_RATE_LIMIT_MAX;
    const prevTtl = process.env.LOGIN_RATE_LIMIT_TTL_SECONDS;
    process.env.LOGIN_RATE_LIMIT_MAX = '3';
    process.env.LOGIN_RATE_LIMIT_TTL_SECONDS = '60';

    let throttledApp: INestApplication | undefined;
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

      throttledApp = moduleRef.createNestApplication();
      configureApp(throttledApp);
      await throttledApp.init();

      for (let i = 0; i < 3; i += 1) {
        await request(throttledApp.getHttpServer())
          .post('/api/v1/auth/login')
          .send({
            username: 'owner_utama',
            password: 'WrongPassword#999',
            clientType: 'WEB_ADMIN',
          })
          .expect(401);
      }

      const rateLimitedRes = await request(throttledApp.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          username: 'owner_utama',
          password: 'WrongPassword#999',
          clientType: 'WEB_ADMIN',
        })
        .expect(429);

      expect(rateLimitedRes.body.error.code).toBe('RATE_LIMITED');
    } finally {
      if (throttledApp) {
        await throttledApp.close();
      }
      if (prevMax === undefined) delete process.env.LOGIN_RATE_LIMIT_MAX;
      else process.env.LOGIN_RATE_LIMIT_MAX = prevMax;
      if (prevTtl === undefined) delete process.env.LOGIN_RATE_LIMIT_TTL_SECONDS;
      else process.env.LOGIN_RATE_LIMIT_TTL_SECONDS = prevTtl;
    }
  });
});
