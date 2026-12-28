import {
  BadRequestException,
  type INestApplication,
  ValidationPipe,
  type ValidationError,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { OpenAPIObject } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';

import { GlobalExceptionFilter } from './common/filters/global-exception.filter.js';
import { RequestLoggingInterceptor } from './common/interceptors/request-logging.interceptor.js';
import { parseCorsOrigins, type EnvConfig } from './config/env.schema.js';
import { setupSwagger } from './swagger/openapi.config.js';

export const API_GLOBAL_PREFIX = 'api/v1';

interface FlattenedValidationDetail {
  field: string;
  constraints: string[];
}

function flattenValidationErrors(
  errors: ValidationError[],
  parentPath = '',
): FlattenedValidationDetail[] {
  const details: FlattenedValidationDetail[] = [];

  for (const error of errors) {
    const field = parentPath ? `${parentPath}.${error.property}` : error.property;
    if (error.constraints) {
      details.push({
        field,
        constraints: Object.values(error.constraints),
      });
    }
    if (error.children && error.children.length > 0) {
      details.push(...flattenValidationErrors(error.children, field));
    }
  }

  return details;
}

export function configureApp(app: INestApplication): {
  nodeEnv: EnvConfig['NODE_ENV'];
  host: string;
  port: number;
  corsOrigins: string[];
  openApiDocument: OpenAPIObject | null;
} {
  const configService = app.get<ConfigService<EnvConfig, true>>(ConfigService);
  const nodeEnv = configService.get('NODE_ENV', { infer: true });
  const host = configService.get('HOST', { infer: true });
  const port = configService.get('PORT', { infer: true });
  const corsOrigins = parseCorsOrigins(configService.get('CORS_ORIGINS', { infer: true }));

  const httpAdapterInstance = app.getHttpAdapter().getInstance() as {
    set?: (setting: string, val: unknown) => void;
  };
  if (typeof httpAdapterInstance?.set === 'function') {
    // Percayai 1 hop reverse proxy (Caddy/TLS) agar req.ip untuk rate limiter akurat.
    httpAdapterInstance.set('trust proxy', 1);
  }

  app.use(cookieParser());
  app.setGlobalPrefix(API_GLOBAL_PREFIX);

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
      'X-Device-Id',
      'X-Request-Id',
    ],
    exposedHeaders: ['X-Request-Id', 'X-Idempotent-Replayed', 'Retry-After'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      exceptionFactory: (errors: ValidationError[]) =>
        new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: flattenValidationErrors(errors),
        }),
    }),
  );

  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalInterceptors(new RequestLoggingInterceptor());
  app.enableShutdownHooks();

  const openApiDocument = setupSwagger(app, nodeEnv);

  return {
    nodeEnv,
    host,
    port,
    corsOrigins,
    openApiDocument,
  };
}
