import { Module } from '@nestjs/common';

import { CategoriesController, PublicCategoriesController } from './categories.controller.js';
import { CategoriesService } from './categories.service.js';
import {
  ProductCodesController,
  ProductsController,
  ProductUnitsController,
  PublicProductsController,
} from './products.controller.js';
import { ProductsService } from './products.service.js';

@Module({
  controllers: [
    CategoriesController,
    PublicCategoriesController,
    ProductsController,
    ProductUnitsController,
    ProductCodesController,
    PublicProductsController,
  ],
  providers: [CategoriesService, ProductsService],
  exports: [CategoriesService, ProductsService],
})
export class CatalogModule {}
