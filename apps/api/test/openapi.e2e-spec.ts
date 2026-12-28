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
import { StorageModule } from '../src/storage/storage.module.js';

describe('OpenAPI 3.1.0 & Swagger (E2E)', () => {
  let app: INestApplication;

  beforeAll(async () => {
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

  it('serves a valid OpenAPI 3.1.0 specification at /docs-json documenting Tahap 3-7 endpoints', async () => {
    const response = await request(app.getHttpServer()).get('/docs-json').expect(200);

    const spec = response.body;
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.info.title).toBe('Cahaya Maspul API');
    expect(spec.info.version).toBe('1.0.0');

    // Health & Monitoring
    expect(spec.paths['/api/v1/health/live']?.get).toBeDefined();
    expect(spec.paths['/api/v1/health/ready']?.get).toBeDefined();
    expect(spec.paths['/api/v1/health/monitoring']?.get).toBeDefined();

    // Auth, Users, Devices, Settings
    expect(spec.paths['/api/v1/auth/login']?.post).toBeDefined();
    expect(spec.paths['/api/v1/auth/me']?.get).toBeDefined();
    expect(spec.paths['/api/v1/auth/session/upgrade']?.post).toBeDefined();
    expect(spec.paths['/api/v1/auth/refresh']?.post).toBeDefined();
    expect(spec.paths['/api/v1/auth/logout']?.post).toBeDefined();
    expect(spec.paths['/api/v1/users']?.get).toBeDefined();
    expect(spec.paths['/api/v1/users']?.post).toBeDefined();
    expect(spec.paths['/api/v1/users/{id}']?.patch).toBeDefined();
    expect(spec.paths['/api/v1/devices']?.get).toBeDefined();
    expect(spec.paths['/api/v1/devices/{id}/activate']?.post).toBeDefined();
    expect(spec.paths['/api/v1/devices/{id}/revoke']?.post).toBeDefined();
    expect(spec.paths['/api/v1/settings']?.get).toBeDefined();
    expect(spec.paths['/api/v1/settings']?.patch).toBeDefined();
    expect(spec.paths['/api/v1/public/store-profile']?.get).toBeDefined();

    // Catalog, Multi-unit, Price Histories, Codes, Images, Public Catalog
    expect(spec.paths['/api/v1/categories']?.get).toBeDefined();
    expect(spec.paths['/api/v1/categories']?.post).toBeDefined();
    expect(spec.paths['/api/v1/categories/{id}']?.patch).toBeDefined();
    expect(spec.paths['/api/v1/public/categories']?.get).toBeDefined();
    expect(spec.paths['/api/v1/products']?.get).toBeDefined();
    expect(spec.paths['/api/v1/products']?.post).toBeDefined();
    expect(spec.paths['/api/v1/products/{id}']?.patch).toBeDefined();
    expect(spec.paths['/api/v1/products/{id}/image']?.post).toBeDefined();
    expect(spec.paths['/api/v1/products/{id}/image']?.delete).toBeDefined();
    expect(spec.paths['/api/v1/products/{id}/units']?.post).toBeDefined();
    expect(spec.paths['/api/v1/product-units/{unitId}']?.patch).toBeDefined();
    expect(spec.paths['/api/v1/product-units/{unitId}/price-histories']?.get).toBeDefined();
    expect(spec.paths['/api/v1/product-units/{unitId}/codes']?.post).toBeDefined();
    expect(spec.paths['/api/v1/product-codes/{codeId}']?.patch).toBeDefined();
    expect(spec.paths['/api/v1/product-codes/{codeId}']?.delete).toBeDefined();
    expect(spec.paths['/api/v1/public/products']?.get).toBeDefined();
    expect(spec.paths['/api/v1/public/products/{idOrSlug}']?.get).toBeDefined();

    // Phase 2 endpoints documented
    expect(spec.paths['/api/v1/auth/owner-pin']?.put).toBeDefined();
    expect(spec.paths['/api/v1/auth/owner-approval']?.post).toBeDefined();
    expect(spec.paths['/api/v1/stock-pools']?.get).toBeDefined();
    expect(spec.paths['/api/v1/inventory/opening-balance']?.post).toBeDefined();
    expect(spec.paths['/api/v1/inventory/adjustments']?.post).toBeDefined();
    expect(spec.paths['/api/v1/inventory/package-breaks']?.post).toBeDefined();
    expect(spec.paths['/api/v1/inventory/reconcile']?.post).toBeDefined();
    expect(spec.paths['/api/v1/purchases']?.post).toBeDefined();
    expect(spec.paths['/api/v1/purchases/{id}/receive']?.post).toBeDefined();
    expect(spec.paths['/api/v1/pos/sync/catalog']?.get).toBeDefined();
    expect(spec.paths['/api/v1/pos/lookup/code/{code}']?.get).toBeDefined();
    expect(spec.paths['/api/v1/pos/cart/validate']?.post).toBeDefined();
    expect(spec.paths['/api/v1/pos/sales']?.post).toBeDefined();
    expect(spec.paths['/api/v1/pos/sales/{id}/returns']?.post).toBeDefined();
    expect(spec.paths['/api/v1/public/web-orders']?.post).toBeDefined();
    expect(spec.paths['/api/v1/web-orders/{id}/status']?.patch).toBeDefined();
    expect(spec.paths['/api/v1/web-orders/{id}/payments']?.post).toBeDefined();
    expect(spec.paths['/api/v1/payments/{id}/confirm']?.patch).toBeDefined();
    expect(spec.paths['/api/v1/payments/{id}/cancel']?.patch).toBeDefined();

    // Phase 6A Reporting & Read-Only Audit Logs documented
    expect(spec.paths['/api/v1/reports/sales-summary']?.get).toBeDefined();
    expect(spec.paths['/api/v1/reports/sales-by-product']?.get).toBeDefined();
    expect(spec.paths['/api/v1/reports/sales-by-cashier']?.get).toBeDefined();
    expect(spec.paths['/api/v1/reports/payments-cash-flow']?.get).toBeDefined();
    expect(spec.paths['/api/v1/reports/hpp-gross-profit']?.get).toBeDefined();
    expect(spec.paths['/api/v1/reports/inventory-valuation']?.get).toBeDefined();
    expect(spec.paths['/api/v1/reports/reconciliation-status']?.get).toBeDefined();
    expect(spec.paths['/api/v1/audit-logs']?.get).toBeDefined();
    expect(spec.paths['/api/v1/audit-logs/{id}']?.get).toBeDefined();

    // Still zero public Owner registration endpoint
    expect(spec.paths['/api/v1/auth/register']).toBeUndefined();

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
          StorageModule,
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
