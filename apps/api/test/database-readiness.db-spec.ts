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
import { StorageModule } from '../src/storage/storage.module.js';

function loadApiEnv(): {
  databaseUrl: string;
  s3Endpoint: string;
  s3Region: string;
  s3AccessKey: string;
  s3SecretKey: string;
  s3Bucket: string;
} {
  const apiEnvPath = resolve(import.meta.dirname, '../.env');
  if (existsSync(apiEnvPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(apiEnvPath);
  }
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const s3Endpoint = process.env.S3_ENDPOINT?.trim() || 'http://127.0.0.1:9000';
  const s3Region = process.env.S3_REGION?.trim() || 'us-east-1';
  const s3AccessKey = process.env.S3_ACCESS_KEY?.trim();
  const s3SecretKey = process.env.S3_SECRET_KEY?.trim();
  const s3Bucket = process.env.S3_BUCKET?.trim() || 'cahaya-maspul-media';

  if (!databaseUrl || !s3AccessKey || !s3SecretKey) {
    throw new Error('DATABASE_URL, S3_ACCESS_KEY, and S3_SECRET_KEY are required in apps/api/.env');
  }
  return { databaseUrl, s3Endpoint, s3Region, s3AccessKey, s3SecretKey, s3Bucket };
}

async function createHealthApp(overrides: {
  databaseUrl: string;
  s3Endpoint: string;
  s3AccessKey: string;
  s3SecretKey: string;
  s3Bucket: string;
}): Promise<INestApplication> {
  const envKeys = [
    'NODE_ENV',
    'HOST',
    'PORT',
    'CORS_ORIGINS',
    'DATABASE_URL',
    'JWT_SECRET',
    'S3_ENDPOINT',
    'S3_REGION',
    'S3_ACCESS_KEY',
    'S3_SECRET_KEY',
    'S3_BUCKET',
    'S3_FORCE_PATH_STYLE',
    'S3_SIGNED_URL_TTL_SECONDS',
  ] as const;

  const previousEnv: Record<string, string | undefined> = {};
  for (const key of envKeys) {
    previousEnv[key] = process.env[key];
  }

  process.env.NODE_ENV = 'test';
  process.env.HOST = '127.0.0.1';
  process.env.PORT = '3000';
  process.env.CORS_ORIGINS = 'http://localhost:5173';
  process.env.DATABASE_URL = overrides.databaseUrl;
  process.env.JWT_SECRET = 'readiness_test_jwt_secret_at_least_32_characters';
  process.env.S3_ENDPOINT = overrides.s3Endpoint;
  process.env.S3_REGION = 'us-east-1';
  process.env.S3_ACCESS_KEY = overrides.s3AccessKey;
  process.env.S3_SECRET_KEY = overrides.s3SecretKey;
  process.env.S3_BUCKET = overrides.s3Bucket;
  process.env.S3_FORCE_PATH_STYLE = 'true';
  process.env.S3_SIGNED_URL_TTL_SECONDS = '900';

  try {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          validationSchema: envSchema,
        }),
        DatabaseModule,
        StorageModule,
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

describe('H. Combined Readiness (Real PostgreSQL 16 + Real MinIO) & Error Sanitization', () => {
  it('returns HTTP 200 on /api/v1/health/ready and /live when PostgreSQL and MinIO are both reachable', async () => {
    const env = loadApiEnv();
    const app = await createHealthApp(env);

    try {
      const liveRes = await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
      expect(liveRes.body.data.status).toBe('ok');

      const readyRes = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);
      expect(readyRes.body.data).toEqual({
        status: 'ok',
        check: 'ready',
        database: 'up',
        storage: 'up',
        uptimeSeconds: expect.any(Number),
      });
    } finally {
      await app.close();
    }
  });

  it('returns HTTP 503 on /api/v1/health/ready while /live stays HTTP 200 when PostgreSQL is unreachable, and sanitizes startup errors', async () => {
    const env = loadApiEnv();
    const secretPassword = 'UltraSecretPassword12345';
    const unreachableUrl = `postgresql://bad_user:${secretPassword}@127.0.0.1:59999/nonexistent_db`;
    const app = await createHealthApp({ ...env, databaseUrl: unreachableUrl });

    try {
      const liveRes = await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
      expect(liveRes.body.data.status).toBe('ok');

      const readyRes = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(503);
      expect(readyRes.body.error.code).toBe('SERVICE_UNAVAILABLE');
      expect(JSON.stringify(readyRes.body)).not.toContain(secretPassword);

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

  it('returns HTTP 503 on /api/v1/health/ready while /live stays HTTP 200 when MinIO is unreachable without leaking S3 secrets', async () => {
    const env = loadApiEnv();
    const fakeSecret = 'SuperSecretMinioKey99999';
    const app = await createHealthApp({
      ...env,
      s3Endpoint: 'http://127.0.0.1:59998',
      s3SecretKey: fakeSecret,
    });

    try {
      const liveRes = await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
      expect(liveRes.body.data.status).toBe('ok');

      const readyRes = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(503);
      expect(readyRes.body.error.code).toBe('SERVICE_UNAVAILABLE');
      expect(readyRes.body.error.message).toContain('Object storage');
      expect(JSON.stringify(readyRes.body)).not.toContain(fakeSecret);
    } finally {
      await app.close();
    }
  });
});
