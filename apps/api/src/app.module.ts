import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { AppCoreModule } from './app-core.module.js';
import { envSchema } from './config/env.schema.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      ignoreEnvFile: process.env.NODE_ENV === 'test',
      validationSchema: envSchema,
    }),
    AppCoreModule,
  ],
})
export class AppModule {}
