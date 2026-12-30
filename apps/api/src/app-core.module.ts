import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';

import { AuthModule } from './auth/auth.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { DeviceGuard } from './common/guards/device.guard.js';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { RolesGuard } from './common/guards/roles.guard.js';
import { TokenScopeGuard } from './common/guards/token-scope.guard.js';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware.js';
import type { EnvConfig } from './config/env.schema.js';
import { DatabaseModule } from './database/database.module.js';
import { DevicesModule } from './devices/devices.module.js';
import { HealthModule } from './health/health.module.js';
import { IdempotencyModule } from './idempotency/idempotency.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { PosModule } from './pos/pos.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { ShoppingNotesModule } from './shopping-notes/shopping-notes.module.js';
import { StorageModule } from './storage/storage.module.js';
import { UsersModule } from './users/users.module.js';
import { WebOrdersModule } from './web-orders/web-orders.module.js';

@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<EnvConfig, true>) => [
        {
          name: 'login',
          ttl: configService.get('LOGIN_RATE_LIMIT_TTL_SECONDS', { infer: true }) * 1000,
          limit: configService.get('LOGIN_RATE_LIMIT_MAX', { infer: true }),
        },
      ],
    }),
    DatabaseModule,
    StorageModule,
    IdempotencyModule,
    HealthModule,
    AuthModule,
    UsersModule,
    DevicesModule,
    SettingsModule,
    CatalogModule,
    InventoryModule,
    PaymentsModule,
    PosModule,
    WebOrdersModule,
    ReportsModule,
    ShoppingNotesModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: TokenScopeGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: DeviceGuard },
  ],
})
export class AppCoreModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
