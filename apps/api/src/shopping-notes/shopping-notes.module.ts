import { Module } from '@nestjs/common';

import { ShoppingNotesController } from './shopping-notes.controller.js';
import { ShoppingNotesService } from './shopping-notes.service.js';

@Module({
  controllers: [ShoppingNotesController],
  providers: [ShoppingNotesService],
  exports: [ShoppingNotesService],
})
export class ShoppingNotesModule {}
