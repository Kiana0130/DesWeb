import 'reflect-metadata';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configureApp } from '../src/app.bootstrap.js';
import { AppModule } from '../src/app.module.js';
import { HealthService } from '../src/health/health.service.js';

describe('Health Endpoints (E2E)', () => {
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

  it('GET /api/v1/health/live returns 200 with standard envelope and echoed X-Request-Id', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .set('X-Request-Id', 'req_e2e_live_001')
      .set('Origin', 'http://localhost:5173')
      .expect(200);

    expect(response.headers['x-request-id']).toBe('req_e2e_live_001');
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(response.body).toEqual({
      data: {
        status: 'ok',
        check: 'live',
        uptimeSeconds: expect.any(Number),
      },
      meta: {
        requestId: 'req_e2e_live_001',
        timestamp: expect.any(String),
      },
    });
  });

  it('GET /api/v1/health/ready returns 200 after bootstrap and generates X-Request-Id when omitted', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(200);

    expect(response.headers['x-request-id']).toMatch(/^req_/);
    expect(response.body.data).toEqual({
      status: 'ok',
      check: 'ready',
      uptimeSeconds: expect.any(Number),
    });
    expect(response.body.meta.requestId).toBe(response.headers['x-request-id']);
  });

  it('GET /api/v1/health/ready returns 503 when application enters shutdown state', async () => {
    const healthService = app.get(HealthService);
    healthService.beforeApplicationShutdown();

    try {
      const response = await request(app.getHttpServer())
        .get('/api/v1/health/ready')
        .expect(503);

      expect(response.body).toEqual({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Application is not ready to accept traffic',
          requestId: expect.stringMatching(/^req_/),
          timestamp: expect.any(String),
        },
      });
    } finally {
      healthService.onApplicationBootstrap();
    }
  });
});
