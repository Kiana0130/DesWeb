import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Response } from 'express';

import { getRequestId, type RequestWithId } from '../constants/request-id.constant.js';

interface StructuredHttpErrorPayload {
  code?: string;
  message?: string | string[];
  details?: unknown[];
}

interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown[];
    requestId: string;
    timestamp: string;
  };
}

function defaultCodeForStatus(status: number): string {
  switch (status) {
    case 400:
      return 'BAD_REQUEST';
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'RESOURCE_NOT_FOUND';
    case 405:
      return 'METHOD_NOT_ALLOWED';
    case 409:
      return 'CONFLICT';
    case 422:
      return 'UNPROCESSABLE_ENTITY';
    case 429:
      return 'RATE_LIMITED';
    case 503:
      return 'SERVICE_UNAVAILABLE';
    default:
      return status >= 500 ? 'INTERNAL_SERVER_ERROR' : 'HTTP_ERROR';
  }
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<RequestWithId>();
    const response = http.getResponse<Response>();

    const requestId = getRequestId(request);
    response.setHeader('X-Request-Id', requestId);

    const timestamp = new Date().toISOString();
    const path = request.originalUrl || request.url;

    if (exception instanceof ThrottlerException) {
      this.logger.warn({
        event: 'rate_limit_exceeded',
        requestId,
        method: request.method,
        path,
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
      });

      response.status(HttpStatus.TOO_MANY_REQUESTS).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Terlalu banyak percobaan. Silakan coba lagi beberapa saat lagi.',
          requestId,
          timestamp,
        },
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const rawResponse = exception.getResponse();

      let code = defaultCodeForStatus(status);
      let message = exception.message || 'Request failed';
      let details: unknown[] | undefined;

      if (typeof rawResponse === 'string') {
        message = rawResponse;
      } else if (rawResponse && typeof rawResponse === 'object') {
        const payload = rawResponse as StructuredHttpErrorPayload;
        if (typeof payload.code === 'string' && payload.code.length > 0) {
          code = payload.code;
        }
        if (Array.isArray(payload.message)) {
          message = 'Request validation failed';
          details = payload.message;
          if (status === 400) {
            code = 'VALIDATION_ERROR';
          }
        } else if (typeof payload.message === 'string' && payload.message.length > 0) {
          message = payload.message;
        }
        if (Array.isArray(payload.details)) {
          details = payload.details;
        }
      }

      if (status >= 500) {
        this.logger.error({
          event: 'http_exception',
          requestId,
          method: request.method,
          path,
          statusCode: status,
          code,
          message,
        });
      } else {
        this.logger.warn({
          event: 'http_exception',
          requestId,
          method: request.method,
          path,
          statusCode: status,
          code,
        });
      }

      if (code === 'IDEMPOTENCY_IN_PROGRESS') {
        response.setHeader('Retry-After', '2');
      }

      const body: ApiErrorResponse = {
        error: {
          code,
          message,
          ...(details !== undefined ? { details } : {}),
          requestId,
          timestamp,
        },
      };

      response.status(status).json(body);
      return;
    }

    // Unexpected error: never expose internal details or stack traces to client.
    this.logger.error({
      event: 'unhandled_exception',
      requestId,
      method: request.method,
      path,
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      errorName: exception instanceof Error ? exception.name : 'UnknownError',
      errorMessage: exception instanceof Error ? exception.message : 'Non-Error exception thrown',
    });

    const body: ApiErrorResponse = {
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error',
        requestId,
        timestamp,
      },
    };

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json(body);
  }
}
