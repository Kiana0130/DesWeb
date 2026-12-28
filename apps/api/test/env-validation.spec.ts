import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { envSchema, parseCorsOrigins } from '../src/config/env.schema.js';

const VALID_BASE_ENV = {
  CORS_ORIGINS: 'http://localhost:5173, https://toko.example.com',
  DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/cahaya_maspul_dev',
  JWT_SECRET: 'unit_test_jwt_secret_must_be_at_least_32_characters',
  S3_ENDPOINT: 'http://127.0.0.1:9000',
  S3_ACCESS_KEY: 'minio_dev_key',
  S3_SECRET_KEY: 'minio_dev_secret',
  S3_BUCKET: 'cahaya-maspul-media',
};

describe('Environment Configuration Validation (Zod Standard Schema)', () => {
  it('accepts valid environment values and applies safe defaults', () => {
    const result = envSchema.safeParse(VALID_BASE_ENV);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.NODE_ENV).toBe('development');
      expect(result.data.HOST).toBe('127.0.0.1');
      expect(result.data.PORT).toBe(3000);
      expect(result.data.JWT_ACCESS_TTL_SECONDS).toBe(900);
      expect(result.data.REFRESH_TOKEN_TTL_DAYS).toBe(14);
      expect(result.data.LOGIN_RATE_LIMIT_TTL_SECONDS).toBe(60);
      expect(result.data.LOGIN_RATE_LIMIT_MAX).toBe(20);
      expect(result.data.S3_REGION).toBe('us-east-1');
      expect(result.data.S3_FORCE_PATH_STYLE).toBe(true);
      expect(result.data.S3_SIGNED_URL_TTL_SECONDS).toBe(900);
      expect(parseCorsOrigins(result.data.CORS_ORIGINS)).toEqual([
        'http://localhost:5173',
        'https://toko.example.com',
      ]);
    }
  });

  it('rejects unsupported NODE_ENV values', () => {
    const result = envSchema.safeParse({
      ...VALID_BASE_ENV,
      NODE_ENV: 'staging',
    });

    expect(result.success).toBe(false);
  });

  it.each(['', 'abc', '0', '65536', '-1', '3000.5'])('rejects invalid PORT "%s"', (invalidPort) => {
    const result = envSchema.safeParse({
      ...VALID_BASE_ENV,
      NODE_ENV: 'development',
      PORT: invalidPort,
    });

    expect(result.success).toBe(false);
  });

  it.each([
    undefined,
    '',
    '   ',
    '*',
    'http://localhost:5173,*',
    'not-a-url',
    'ftp://example.com',
    'http://localhost:5173/path',
  ])('rejects missing, wildcard, or malformed CORS_ORIGINS (%s)', (invalidOrigins) => {
    const result = envSchema.safeParse({
      ...VALID_BASE_ENV,
      CORS_ORIGINS: invalidOrigins,
    });

    expect(result.success).toBe(false);
  });

  it.each([
    undefined,
    '',
    '   ',
    'not-a-uri',
    'mysql://user:pass@127.0.0.1:3306/db',
    'http://127.0.0.1:5432/db',
    'postgresql://127.0.0.1:5432/',
  ])('rejects missing or invalid DATABASE_URL (%s)', (invalidDbUrl) => {
    const result = envSchema.safeParse({
      ...VALID_BASE_ENV,
      DATABASE_URL: invalidDbUrl,
    });

    expect(result.success).toBe(false);
  });

  it.each([undefined, '', 'short-secret-under-32-chars'])(
    'rejects missing or weak JWT_SECRET (%s)',
    (invalidSecret) => {
      const result = envSchema.safeParse({
        ...VALID_BASE_ENV,
        JWT_SECRET: invalidSecret,
      });
      expect(result.success).toBe(false);
    },
  );

  it('rejects missing or invalid MinIO / S3 settings', () => {
    expect(envSchema.safeParse({ ...VALID_BASE_ENV, S3_ENDPOINT: 'ftp://minio:9000' }).success).toBe(
      false,
    );
    expect(envSchema.safeParse({ ...VALID_BASE_ENV, S3_BUCKET: 'UPPERCASE_INVALID' }).success).toBe(
      false,
    );
    expect(envSchema.safeParse({ ...VALID_BASE_ENV, S3_ACCESS_KEY: '' }).success).toBe(false);
    expect(envSchema.safeParse({ ...VALID_BASE_ENV, S3_SECRET_KEY: '' }).success).toBe(false);
  });

  it('validates optional S3_PUBLIC_ENDPOINT and enforces https:// in production', () => {
    const devResult = envSchema.safeParse({
      ...VALID_BASE_ENV,
      S3_PUBLIC_ENDPOINT: 'https://media.cahayamaspul.my.id',
    });
    expect(devResult.success).toBe(true);

    const invalidUrl = envSchema.safeParse({
      ...VALID_BASE_ENV,
      S3_PUBLIC_ENDPOINT: 'not-a-url',
    });
    expect(invalidUrl.success).toBe(false);

    const prodHttp = envSchema.safeParse({
      ...VALID_BASE_ENV,
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://cahayamaspul.my.id',
      JWT_SECRET: 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0',
      S3_ACCESS_KEY: 'cahaya_maspul_s3_prod',
      S3_SECRET_KEY: 'super_secret_prod_s3_key_2026',
      S3_PUBLIC_ENDPOINT: 'http://media.cahayamaspul.my.id',
    });
    expect(prodHttp.success).toBe(false);

    const prodHttps = envSchema.safeParse({
      ...VALID_BASE_ENV,
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://cahayamaspul.my.id',
      JWT_SECRET: 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0',
      S3_ACCESS_KEY: 'cahaya_maspul_s3_prod',
      S3_SECRET_KEY: 'super_secret_prod_s3_key_2026',
      S3_PUBLIC_ENDPOINT: 'https://media.cahayamaspul.my.id',
    });
    expect(prodHttps.success).toBe(true);
  });

  it('fails NestJS ConfigModule startup when environment variables are invalid', async () => {
    const previousEnv = {
      NODE_ENV: process.env.NODE_ENV,
      PORT: process.env.PORT,
      HOST: process.env.HOST,
      CORS_ORIGINS: process.env.CORS_ORIGINS,
    };

    try {
      process.env.NODE_ENV = 'invalid_mode';
      process.env.PORT = 'not_a_port';
      process.env.CORS_ORIGINS = '*';

      await expect(
        Test.createTestingModule({
          imports: [
            ConfigModule.forRoot({
              ignoreEnvFile: true,
              validationSchema: envSchema,
            }),
          ],
        }).compile(),
      ).rejects.toThrow();
    } finally {
      for (const [key, value] of Object.entries(previousEnv)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  });
});
