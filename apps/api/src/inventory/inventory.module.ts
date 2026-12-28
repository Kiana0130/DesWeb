import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import {
  InventoryController,
  PurchasesController,
  StockPoolsController,
} from './inventory.controller.js';
import { InventoryEngineService } from './inventory-engine.service.js';
import { InventoryService } from './inventory.service.js';
import { ReconciliationScheduler } from './reconciliation.scheduler.js';
import { ReconciliationService } from './reconciliation.service.js';

@Module({
  imports: [AuthModule, IdempotencyModule],
  controllers: [StockPoolsController, InventoryController, PurchasesController],
  providers: [
    InventoryEngineService,
    InventoryService,
    ReconciliationService,
    ReconciliationScheduler,
  ],
  exports: [
    InventoryEngineService,
    InventoryService,
    ReconciliationService,
    ReconciliationScheduler,
  ],
})
export class InventoryModule {}
