import { Module } from '@nestjs/common';

import { InventoryModule } from '../inventory/inventory.module.js';
import { AuditLogsController } from './audit-logs.controller.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [InventoryModule],
  controllers: [ReportsController, AuditLogsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
