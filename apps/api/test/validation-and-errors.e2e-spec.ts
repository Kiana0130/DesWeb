import 'reflect-metadata';

import { Body, Controller, Get, type INestApplication, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsString, Min } from 'class-validator';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configureApp } from '../src/app.bootstrap.js';
import { AppModule } from '../src/app.module.js';
import { Public } from '../src/common/auth/auth.decorators.js';

/**
 * Test-only DTO & controller mounted exclusively in this E2E suite
 * to verify global ValidationPipe & GlobalExceptionFilter without adding
 * dummy business endpoints to application source code.
 */
class ValidationProbeDto {
  @IsString()
  @IsNotEmpty()
  label!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  count!: number;
}

@Public()
@Controller('__test-probe')
class ValidationProbeController {
  @Post('validate')
  validate(@Body() dto: ValidationProbeDto) {
    return {
      isDtoInstance: dto instanceof ValidationProbeDto,
      label: dto.label,
      count: dto.count,
      countType: typeof dto.count,
    };
  }

  @Get('unexpected-error')
  throwUnexpected(): never {
    throw new Error('Internal secret error details should never be exposed');
  }
}

describe('Global ValidationPipe & Exception Handling (E2E)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.HOST = '127.0.0.1';
    process.env.PORT = '3000';
    process.env.CORS_ORIGINS = 'http://localhost:5173';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ValidationProbeController],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('transforms and accepts valid DTO payload', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/__test-probe/validate')
      .send({ label: 'Beras', count: '3' })
      .expect(201);

    expect(response.body).toEqual({
      isDtoInstance: true,
      label: 'Beras',
      count: 3,
      countType: 'number',
    });
  });

  it('rejects invalid DTO fields with HTTP 400 VALIDATION_ERROR', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/__test-probe/validate')
      .send({ label: '', count: 0 })
      .expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.message).toBe('Request validation failed');
    expect(response.body.error.requestId).toMatch(/^req_/);
    const details = response.body.error.details as Array<{ field: string; constraints: string[] }>;
    expect(Array.isArray(details)).toBe(true);
    expect(details.map((d) => d.field)).toEqual(expect.arrayContaining(['label', 'count']));
  });

  it('rejects unknown/non-whitelisted properties with HTTP 400 VALIDATION_ERROR', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/__test-probe/validate')
      .send({ label: 'Gula', count: 2, injectedRole: 'OWNER' })
      .expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    const details = response.body.error.details as Array<{ field: string; constraints: string[] }>;
    expect(
      details.some(
        (d) =>
          d.field === 'injectedRole' &&
          d.constraints.some((c) => c.includes('should not exist')),
      ),
    ).toBe(true);
  });

  it('returns HTTP 404 RESOURCE_NOT_FOUND for unknown routes', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/does-not-exist')
      .expect(404);

    expect(response.body).toEqual({
      error: {
        code: 'RESOURCE_NOT_FOUND',
        message: expect.any(String),
        requestId: expect.stringMatching(/^req_/),
        timestamp: expect.any(String),
      },
    });
  });

  it('returns HTTP 500 INTERNAL_SERVER_ERROR without exposing internal error or stack trace', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/__test-probe/unexpected-error')
      .expect(500);

    expect(response.body).toEqual({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error',
        requestId: expect.stringMatching(/^req_/),
        timestamp: expect.any(String),
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('Internal secret error');
  });
});
