import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { RequestWithId } from '../common/constants/request-id.constant.js';
import type { DatabaseService } from '../database/database.service.js';
import type { StorageService } from '../storage/storage.service.js';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';

function mockRequest(requestId?: string): RequestWithId {
  return {
    headers: {},
    requestId,
  } as unknown as RequestWithId;
}

function mockDatabaseService(healthy = true): DatabaseService {
  return {
    isHealthy: vi.fn().mockResolvedValue(healthy),
  } as unknown as DatabaseService;
}

function mockStorageService(healthy = true): StorageService {
  return {
    isHealthy: vi.fn().mockResolvedValue(healthy),
  } as unknown as StorageService;
}

describe('HealthService & HealthController', () => {
  it('returns liveness payload with status ok', () => {
    const service = new HealthService(mockDatabaseService(true), mockStorageService(true));
    const result = service.getLiveness();

    expect(result.status).toBe('ok');
    expect(result.check).toBe('live');
    expect(typeof result.uptimeSeconds).toBe('number');
    expect(result.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  it('tracks readiness lifecycle across bootstrap and shutdown', () => {
    const service = new HealthService(mockDatabaseService(true), mockStorageService(true));

    expect(service.isReady()).toBe(false);

    service.onApplicationBootstrap();
    expect(service.isReady()).toBe(true);
    expect(service.getReadiness().check).toBe('ready');
    expect(service.getReadiness().database).toBe('up');
    expect(service.getReadiness().storage).toBe('up');

    service.beforeApplicationShutdown();
    expect(service.isReady()).toBe(false);
  });

  it('HealthController.getLiveness returns envelope even when dependencies are down', () => {
    const service = new HealthService(mockDatabaseService(false), mockStorageService(false));
    const controller = new HealthController(service);

    const response = controller.getLiveness(mockRequest('req_unit_live'));

    expect(response.data.status).toBe('ok');
    expect(response.data.check).toBe('live');
    expect(response.meta.requestId).toBe('req_unit_live');
    expect(Number.isNaN(Date.parse(response.meta.timestamp))).toBe(false);
  });

  it('HealthController.getReadiness requires bootstrap, healthy DB, and healthy Storage', async () => {
    const service = new HealthService(mockDatabaseService(true), mockStorageService(true));
    const controller = new HealthController(service);

    await expect(controller.getReadiness(mockRequest('req_not_ready'))).rejects.toThrow(
      ServiceUnavailableException,
    );

    service.onApplicationBootstrap();
    const response = await controller.getReadiness(mockRequest('req_ready'));

    expect(response.data.status).toBe('ok');
    expect(response.data.check).toBe('ready');
    expect(response.data.database).toBe('up');
    expect(response.data.storage).toBe('up');
    expect(response.meta.requestId).toBe('req_ready');

    const dbDownController = new HealthController(
      (() => {
        const s = new HealthService(mockDatabaseService(false), mockStorageService(true));
        s.onApplicationBootstrap();
        return s;
      })(),
    );
    await expect(dbDownController.getReadiness(mockRequest('req_db_down'))).rejects.toThrow(
      ServiceUnavailableException,
    );

    const storageDownController = new HealthController(
      (() => {
        const s = new HealthService(mockDatabaseService(true), mockStorageService(false));
        s.onApplicationBootstrap();
        return s;
      })(),
    );
    await expect(
      storageDownController.getReadiness(mockRequest('req_storage_down')),
    ).rejects.toThrow(ServiceUnavailableException);
  });
});
