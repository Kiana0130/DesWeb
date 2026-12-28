import { Module } from '@nestjs/common';

import { InventoryModule } from '../inventory/inventory.module.js';
import { PublicWebOrdersController, WebOrdersController } from './web-orders.controller.js';
import { WebOrdersService } from './web-orders.service.js';

@Module({
  imports: [InventoryModule],
  controllers: [PublicWebOrdersController, WebOrdersController],
  providers: [WebOrdersService],
  exports: [WebOrdersService],
})
export class WebOrdersModule {}
