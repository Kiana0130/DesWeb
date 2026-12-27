import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

import type { EnvConfig } from '../config/env.schema.js';

export const SWAGGER_UI_PATH = 'docs';
export const SWAGGER_JSON_PATH = 'docs-json';

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setOpenAPIVersion('3.1.0')
    .setTitle('Cahaya Maspul API')
    .setDescription(
      'Backend REST API untuk sistem operasional toko sembako Cahaya Maspul (Website Pelanggan, Website Admin Owner, dan Aplikasi POS Android).',
    )
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'JWT Access Token (tokenScope: WEB_ADMIN, POS_PENDING, atau POS_ACTIVE)',
      },
      'bearer',
    )
    .addCookieAuth('cm_refresh_token', {
      type: 'apiKey',
      in: 'cookie',
      description: 'HttpOnly refresh token cookie untuk sesi WEB_ADMIN',
    })
    .build();

  return SwaggerModule.createDocument(app, config);
}

export function setupSwagger(
  app: INestApplication,
  nodeEnv: EnvConfig['NODE_ENV'],
): OpenAPIObject | null {
  if (nodeEnv === 'production') {
    return null;
  }

  const document = createOpenApiDocument(app);

  SwaggerModule.setup(SWAGGER_UI_PATH, app, document, {
    jsonDocumentUrl: SWAGGER_JSON_PATH,
    swaggerOptions: {
      persistAuthorization: true,
    },
  });

  return document;
}
