import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import type { RequestWithId } from '../common/constants/request-id.constant.js';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';

function mockRequest(requestId?: string): RequestWithId {
  return {
    headers: {},
    requestId,
  } as unknown as RequestWithId;
}

describe('HealthService & HealthController', () => {
  it('returns liveness payload with status ok', () => {
    const service = new HealthService();
    const result = service.getLiveness();

    expect(result.status).toBe('ok');
    expect(result.check).toBe('live');
    expect(typeof result.uptimeSeconds).toBe('number');
    expect(result.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  it('tracks readiness lifecycle across bootstrap and shutdown', () => {
    const service = new HealthService();

    expect(service.isReady()).toBe(false);

    service.onApplicationBootstrap();
    expect(service.isReady()).toBe(true);
    expect(service.getReadiness().check).toBe('ready');

    service.beforeApplicationShutdown();
    expect(service.isReady()).toBe(false);
  });

  it('HealthController.getLiveness returns envelope with requestId and timestamp', () => {
    const service = new HealthService();
    const controller = new HealthController(service);

    const response = controller.getLiveness(mockRequest('req_unit_live'));

    expect(response.data.status).toBe('ok');
    expect(response.data.check).toBe('live');
    expect(response.meta.requestId).toBe('req_unit_live');
    expect(Number.isNaN(Date.parse(response.meta.timestamp))).toBe(false);
  });

  it('HealthController.getReadiness throws 503 before bootstrap and succeeds after bootstrap', () => {
    const service = new HealthService();
    const controller = new HealthController(service);

    expect(() => controller.getReadiness(mockRequest('req_not_ready'))).toThrow(
      ServiceUnavailableException,
    );

    service.onApplicationBootstrap();
    const response = controller.getReadiness(mockRequest('req_ready'));

    expect(response.data.status).toBe('ok');
    expect(response.data.check).toBe('ready');
    expect(response.meta.requestId).toBe('req_ready');
  });
});
