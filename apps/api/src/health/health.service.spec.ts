import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { RequestWithId } from '../common/constants/request-id.constant.js';
import type { DatabaseService } from '../database/database.service.js';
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

describe('HealthService & HealthController', () => {
  it('returns liveness payload with status ok', () => {
    const service = new HealthService(mockDatabaseService(true));
    const result = service.getLiveness();

    expect(result.status).toBe('ok');
    expect(result.check).toBe('live');
    expect(typeof result.uptimeSeconds).toBe('number');
    expect(result.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  it('tracks readiness lifecycle across bootstrap and shutdown', () => {
    const service = new HealthService(mockDatabaseService(true));

    expect(service.isReady()).toBe(false);

    service.onApplicationBootstrap();
    expect(service.isReady()).toBe(true);
    expect(service.getReadiness().check).toBe('ready');
    expect(service.getReadiness().database).toBe('up');

    service.beforeApplicationShutdown();
    expect(service.isReady()).toBe(false);
  });

  it('HealthController.getLiveness returns envelope with requestId and timestamp', () => {
    const service = new HealthService(mockDatabaseService(false));
    const controller = new HealthController(service);

    const response = controller.getLiveness(mockRequest('req_unit_live'));

    expect(response.data.status).toBe('ok');
    expect(response.data.check).toBe('live');
    expect(response.meta.requestId).toBe('req_unit_live');
    expect(Number.isNaN(Date.parse(response.meta.timestamp))).toBe(false);
  });

  it('HealthController.getReadiness throws 503 before bootstrap or when DB is unavailable, and succeeds when ready + DB healthy', async () => {
    const dbMock = mockDatabaseService(true);
    const service = new HealthService(dbMock);
    const controller = new HealthController(service);

    await expect(controller.getReadiness(mockRequest('req_not_ready'))).rejects.toThrow(
      ServiceUnavailableException,
    );

    service.onApplicationBootstrap();
    const response = await controller.getReadiness(mockRequest('req_ready'));

    expect(response.data.status).toBe('ok');
    expect(response.data.check).toBe('ready');
    expect(response.data.database).toBe('up');
    expect(response.meta.requestId).toBe('req_ready');

    const unhealthyController = new HealthController(
      (() => {
        const s = new HealthService(mockDatabaseService(false));
        s.onApplicationBootstrap();
        return s;
      })(),
    );
    await expect(unhealthyController.getReadiness(mockRequest('req_db_down'))).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
