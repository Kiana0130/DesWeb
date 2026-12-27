import {
  type ArgumentsHost,
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter.js';
import { redactSensitive } from '../src/common/logger/app-logger.service.js';

function createMockHost(requestId = 'req_filter_test') {
  const headers: Record<string, string> = {};
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const setHeader = vi.fn((key: string, value: string) => {
    headers[key] = value;
  });

  const request = {
    method: 'POST',
    url: '/api/v1/test',
    originalUrl: '/api/v1/test',
    headers: {},
    requestId,
  };

  const response = {
    setHeader,
    status,
  };

  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;

  return { host, status, json, setHeader, headers };
}

describe('GlobalExceptionFilter & Log Redaction', () => {
  const filter = new GlobalExceptionFilter();

  it('formats structured validation BadRequestException with HTTP 400 and details', () => {
    const { host, status, json, headers } = createMockHost('req_val_400');

    filter.catch(
      new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: [{ field: 'name', constraints: ['name should not be empty'] }],
      }),
      host,
    );

    expect(headers['X-Request-Id']).toBe('req_val_400');
    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: [{ field: 'name', constraints: ['name should not be empty'] }],
          requestId: 'req_val_400',
        }),
      }),
    );
  });

  it('maps NotFoundException to HTTP 404 RESOURCE_NOT_FOUND', () => {
    const { host, status, json } = createMockHost('req_404');

    filter.catch(new NotFoundException('Cannot GET /api/v1/unknown'), host);

    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: 'RESOURCE_NOT_FOUND',
          requestId: 'req_404',
        }),
      }),
    );
  });

  it('maps ServiceUnavailableException to HTTP 503 SERVICE_UNAVAILABLE', () => {
    const { host, status, json } = createMockHost('req_503');

    filter.catch(new ServiceUnavailableException('Not ready'), host);

    expect(status).toHaveBeenCalledWith(503);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: 'SERVICE_UNAVAILABLE',
          message: 'Not ready',
          requestId: 'req_503',
        }),
      }),
    );
  });

  it('maps unexpected errors to HTTP 500 without leaking internal message or stack trace', () => {
    const { host, status, json } = createMockHost('req_500');
    const secretError = new Error('Sensitive internal failure: db_password=supersecret');

    filter.catch(secretError, host);

    expect(status).toHaveBeenCalledWith(500);
    const payload = json.mock.calls[0]?.[0];
    expect(payload).toEqual({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error',
        requestId: 'req_500',
        timestamp: expect.any(String),
      },
    });
    expect(JSON.stringify(payload)).not.toContain('Sensitive internal failure');
    expect(JSON.stringify(payload)).not.toContain('supersecret');
    expect(JSON.stringify(payload)).not.toContain('stack');
  });

  it('redacts sensitive fields recursively in logger payloads', () => {
    const sanitized = redactSensitive({
      event: 'test',
      password: 'plain-password',
      nested: {
        authorization: 'Bearer secret-jwt',
        accessToken: 'abc',
        safeField: 'visible',
      },
    });

    expect(sanitized).toEqual({
      event: 'test',
      password: '[REDACTED]',
      nested: {
        authorization: '[REDACTED]',
        accessToken: '[REDACTED]',
        safeField: 'visible',
      },
    });
  });
});
