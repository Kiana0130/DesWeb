import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';

import { API_GLOBAL_PREFIX, configureApp } from './app.bootstrap.js';
import { AppModule } from './app.module.js';
import { AppLogger } from './common/logger/app-logger.service.js';
import { DatabaseService } from './database/database.service.js';
import { SWAGGER_JSON_PATH, SWAGGER_UI_PATH } from './swagger/openapi.config.js';

async function bootstrap(): Promise<void> {
  const logger = new AppLogger('Bootstrap');
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    logger,
  });

  app.useLogger(logger);

  const { nodeEnv, host, port, openApiDocument } = configureApp(app);

  const databaseService = app.get(DatabaseService);
  await databaseService.assertConnection();

  await app.listen(port, host);

  logger.log({
    event: 'application_started',
    nodeEnv,
    host,
    port,
    apiPrefix: `/${API_GLOBAL_PREFIX}`,
    swaggerEnabled: openApiDocument !== null,
    ...(openApiDocument !== null
      ? {
          swaggerUrl: `http://${host}:${port}/${SWAGGER_UI_PATH}`,
          openApiJsonUrl: `http://${host}:${port}/${SWAGGER_JSON_PATH}`,
        }
      : {}),
  });
}

bootstrap().catch((error: unknown) => {
  const logger = new AppLogger('Bootstrap');
  logger.error({
    event: 'application_bootstrap_failed',
    errorName: error instanceof Error ? error.name : 'UnknownError',
    errorMessage: error instanceof Error ? error.message : 'Unexpected startup error',
  });
  process.exit(1);
});
