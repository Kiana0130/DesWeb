import 'reflect-metadata';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { configureApp } from '../src/app.bootstrap.js';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';
import { HealthService } from '../src/health/health.service.js';
import { StorageService } from '../src/storage/storage.service.js';

describe('Health Endpoints (E2E)', () => {
  let app: INestApplication;
  const isDbHealthyMock = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
  const isStorageHealthyMock = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DatabaseService)
      .useValue({
        isHealthy: isDbHealthyMock,
        assertConnection: vi.fn().mockResolvedValue(undefined),
        onApplicationShutdown: vi.fn().mockResolvedValue(undefined),
      })
      .overrideProvider(StorageService)
      .useValue({
        isHealthy: isStorageHealthyMock,
        onApplicationShutdown: vi.fn(),
      })
      .compile();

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

  it('GET /api/v1/health/ready returns 200 after bootstrap when database and storage are healthy', async () => {
    isDbHealthyMock.mockResolvedValueOnce(true);
    isStorageHealthyMock.mockResolvedValueOnce(true);

    const response = await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(200);

    expect(response.headers['x-request-id']).toMatch(/^req_/);
    expect(response.body.data).toEqual({
      status: 'ok',
      check: 'ready',
      database: 'up',
      storage: 'up',
      uptimeSeconds: expect.any(Number),
    });
    expect(response.body.meta.requestId).toBe(response.headers['x-request-id']);
  });

  it('GET /api/v1/health/ready returns 503 when database is unavailable while liveness remains 200', async () => {
    isDbHealthyMock.mockResolvedValueOnce(false);
    isStorageHealthyMock.mockResolvedValueOnce(true);

    const readyResponse = await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(503);

    expect(readyResponse.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(readyResponse.body.error.message).toContain('Database');

    await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
  });

  it('GET /api/v1/health/ready returns 503 when object storage is unavailable while liveness remains 200', async () => {
    isDbHealthyMock.mockResolvedValueOnce(true);
    isStorageHealthyMock.mockResolvedValueOnce(false);

    const readyResponse = await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(503);

    expect(readyResponse.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(readyResponse.body.error.message).toContain('Object storage');

    await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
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
