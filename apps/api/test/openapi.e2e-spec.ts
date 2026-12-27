import 'reflect-metadata';

import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { validate as validateOpenApi } from '@scalar/openapi-parser';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configureApp } from '../src/app.bootstrap.js';
import { AppModule } from '../src/app.module.js';
import { envSchema } from '../src/config/env.schema.js';
import { DatabaseModule } from '../src/database/database.module.js';
import { HealthModule } from '../src/health/health.module.js';

describe('OpenAPI 3.1.0 & Swagger (E2E)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.HOST = '127.0.0.1';
    process.env.PORT = '3000';
    process.env.CORS_ORIGINS = 'http://localhost:5173';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves Swagger UI at /docs in non-production environments', async () => {
    const response = await request(app.getHttpServer()).get('/docs').redirects(1).expect(200);

    expect(response.text).toContain('Swagger UI');
  });

  it('serves a valid OpenAPI 3.1.0 specification at /docs-json documenting health endpoints', async () => {
    const response = await request(app.getHttpServer()).get('/docs-json').expect(200);

    const spec = response.body;
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.info.title).toBe('Cahaya Maspul API');
    expect(spec.info.version).toBe('1.0.0');
    expect(spec.paths['/api/v1/health/live']?.get).toBeDefined();
    expect(spec.paths['/api/v1/health/ready']?.get).toBeDefined();

    const validation = await validateOpenApi(spec);
    expect(validation.errors ?? []).toEqual([]);
    expect(validation.valid).toBe(true);
  });

  it('disables Swagger UI and /docs-json when NODE_ENV=production', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousOrigins = process.env.CORS_ORIGINS;
    process.env.NODE_ENV = 'production';
    process.env.CORS_ORIGINS = 'https://cahayamaspul.example.com';

    let prodApp: INestApplication | undefined;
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

      prodApp = moduleRef.createNestApplication();
      const { openApiDocument } = configureApp(prodApp);
      await prodApp.init();

      expect(openApiDocument).toBeNull();
      await request(prodApp.getHttpServer()).get('/docs').expect(404);
      await request(prodApp.getHttpServer()).get('/docs-json').expect(404);
    } finally {
      if (prodApp) {
        await prodApp.close();
      }
      process.env.NODE_ENV = previousNodeEnv;
      process.env.CORS_ORIGINS = previousOrigins;
    }
  });
});
