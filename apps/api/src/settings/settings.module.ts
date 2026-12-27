import { Module } from '@nestjs/common';

import { PublicStoreProfileController, SettingsController } from './settings.controller.js';
import { SettingsService } from './settings.service.js';

@Module({
  controllers: [SettingsController, PublicStoreProfileController],
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}
