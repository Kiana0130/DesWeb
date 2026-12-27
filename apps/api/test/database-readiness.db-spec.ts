import 'reflect-metadata';

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { configureApp } from '../src/app.bootstrap.js';
import { envSchema } from '../src/config/env.schema.js';
import { DatabaseModule } from '../src/database/database.module.js';
import { DatabaseService } from '../src/database/database.service.js';
import { HealthModule } from '../src/health/health.module.js';

function loadApiDatabaseUrl(): string {
  const apiEnvPath = resolve(import.meta.dirname, '../.env');
  if (existsSync(apiEnvPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(apiEnvPath);
  }
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('DATABASE_URL is required in apps/api/.env or environment to run test:db');
  }
  return url;
}

async function createAppWithDatabaseUrl(databaseUrl: string): Promise<INestApplication> {
  const previousEnv = {
    NODE_ENV: process.env.NODE_ENV,
    HOST: process.env.HOST,
    PORT: process.env.PORT,
    CORS_ORIGINS: process.env.CORS_ORIGINS,
    DATABASE_URL: process.env.DATABASE_URL,
  };

  process.env.NODE_ENV = 'test';
  process.env.HOST = '127.0.0.1';
  process.env.PORT = '3000';
  process.env.CORS_ORIGINS = 'http://localhost:5173';
  process.env.DATABASE_URL = databaseUrl;

  try {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          validationSchema: envSchema,
        }),
        DatabaseModule,
        HealthModule,
      ],
    }).compile();

    const app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    return app;
  } finally {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

describe('H. Database Readiness & Startup Error Sanitization (Real PostgreSQL)', () => {
  it('returns HTTP 200 on /api/v1/health/ready and /live when PostgreSQL is reachable', async () => {
    const validDbUrl = loadApiDatabaseUrl();
    const app = await createAppWithDatabaseUrl(validDbUrl);

    try {
      const liveRes = await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
      expect(liveRes.body.data.status).toBe('ok');

      const readyRes = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);
      expect(readyRes.body.data).toEqual({
        status: 'ok',
        check: 'ready',
        database: 'up',
        uptimeSeconds: expect.any(Number),
      });
    } finally {
      await app.close();
    }
  });

  it('returns HTTP 503 on /api/v1/health/ready while /live stays HTTP 200 when PostgreSQL is unreachable, and sanitizes startup errors', async () => {
    const secretPassword = 'UltraSecretPassword12345';
    const unreachableUrl = `postgresql://bad_user:${secretPassword}@127.0.0.1:59999/nonexistent_db`;
    const app = await createAppWithDatabaseUrl(unreachableUrl);

    try {
      // Liveness MUST stay HTTP 200 even when database is down
      const liveRes = await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
      expect(liveRes.body.data.status).toBe('ok');

      // Readiness MUST return HTTP 503
      const readyRes = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(503);
      expect(readyRes.body.error.code).toBe('SERVICE_UNAVAILABLE');
      expect(JSON.stringify(readyRes.body)).not.toContain(secretPassword);

      // Startup assertion MUST fail with clear error without leaking password or URI
      const databaseService = app.get(DatabaseService);
      let caughtError: unknown;
      try {
        await databaseService.assertConnection();
      } catch (error) {
        caughtError = error;
      }

      expect(caughtError).toBeInstanceOf(Error);
      const message = (caughtError as Error).message;
      expect(message).toContain('PostgreSQL connection error');
      expect(message).not.toContain(secretPassword);
      expect(message).not.toContain('postgresql://');
    } finally {
      await app.close();
    }
  });
});
