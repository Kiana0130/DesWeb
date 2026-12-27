import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { envSchema, parseCorsOrigins } from '../src/config/env.schema.js';

describe('Environment Configuration Validation (Zod Standard Schema)', () => {
  it('accepts valid environment values and applies safe defaults', () => {
    const result = envSchema.safeParse({
      CORS_ORIGINS: 'http://localhost:5173, https://toko.example.com',
      DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/cahaya_maspul_dev',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.NODE_ENV).toBe('development');
      expect(result.data.HOST).toBe('127.0.0.1');
      expect(result.data.PORT).toBe(3000);
      expect(result.data.DATABASE_URL).toBe(
        'postgresql://user:pass@127.0.0.1:5432/cahaya_maspul_dev',
      );
      expect(parseCorsOrigins(result.data.CORS_ORIGINS)).toEqual([
        'http://localhost:5173',
        'https://toko.example.com',
      ]);
    }
  });

  it('rejects unsupported NODE_ENV values', () => {
    const result = envSchema.safeParse({
      NODE_ENV: 'staging',
      CORS_ORIGINS: 'http://localhost:5173',
      DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/cahaya_maspul_dev',
    });

    expect(result.success).toBe(false);
  });

  it.each(['', 'abc', '0', '65536', '-1', '3000.5'])('rejects invalid PORT "%s"', (invalidPort) => {
    const result = envSchema.safeParse({
      NODE_ENV: 'development',
      PORT: invalidPort,
      CORS_ORIGINS: 'http://localhost:5173',
      DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/cahaya_maspul_dev',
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
      NODE_ENV: 'development',
      PORT: '3000',
      CORS_ORIGINS: invalidOrigins,
      DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/cahaya_maspul_dev',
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
      NODE_ENV: 'development',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      DATABASE_URL: invalidDbUrl,
    });

    expect(result.success).toBe(false);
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
