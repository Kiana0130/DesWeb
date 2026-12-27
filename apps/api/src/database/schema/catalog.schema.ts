import { desc, sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { stockPools } from './stock-pools.schema.js';
import { users } from './users.schema.js';

export const categories = pgTable(
  'categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 100 }).notNull(),
    slug: varchar('slug', { length: 100 }).notNull().unique(),
    description: text('description'),
    icon: varchar('icon', { length: 64 }),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_categories_active_sort').on(table.isActive, table.sortOrder),
    check('chk_categories_name_non_empty', sql`LENGTH(TRIM(${table.name})) > 0`),
  ],
);

export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sku: varchar('sku', { length: 64 }).unique(),
    name: varchar('name', { length: 160 }).notNull(),
    slug: varchar('slug', { length: 160 }).notNull().unique(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    description: text('description'),
    imageUrl: text('image_url'),
    stockMode: varchar('stock_mode', { length: 16 }).notNull().default('SHARED'),
    isFeatured: boolean('is_featured').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_products_category_active').on(table.categoryId, table.isActive),
    index('idx_products_featured')
      .on(table.isFeatured)
      .where(sql`${table.isActive} = true`),
    index('idx_products_name_trgm').using('gin', sql`${table.name} gin_trgm_ops`),
    check('chk_products_name_non_empty', sql`LENGTH(TRIM(${table.name})) > 0`),
    check('chk_products_stock_mode', sql`${table.stockMode} IN ('SHARED', 'SEPARATE')`),
  ],
);

export const productUnits = pgTable(
  'product_units',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    stockPoolId: uuid('stock_pool_id').notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    unitSymbol: varchar('unit_symbol', { length: 32 }).notNull(),
    deductionQty: numeric('deduction_qty', { precision: 14, scale: 3 }).notNull(),
    sellPrice: bigint('sell_price', { mode: 'number' }).notNull(),
    originalPrice: bigint('original_price', { mode: 'number' }),
    allowFractionalQty: boolean('allow_fractional_qty').notNull().default(false),
    isDefaultWebUnit: boolean('is_default_web_unit').notNull().default(false),
    isWebVisible: boolean('is_web_visible').notNull().default(true),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'fk_product_units_stock_pool_product',
      columns: [table.stockPoolId, table.productId],
      foreignColumns: [stockPools.id, stockPools.productId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    unique('uq_product_units_id_product_pool').on(table.id, table.productId, table.stockPoolId),
    uniqueIndex('uq_product_units_default_web')
      .on(table.productId)
      .where(sql`${table.isDefaultWebUnit} = true`),
    index('idx_product_units_product').on(table.productId, table.isActive),
    index('idx_product_units_pool').on(table.stockPoolId),
    check('chk_product_units_name_non_empty', sql`LENGTH(TRIM(${table.name})) > 0`),
    check('chk_product_units_symbol_non_empty', sql`LENGTH(TRIM(${table.unitSymbol})) > 0`),
    check('chk_product_units_deduction_positive', sql`${table.deductionQty} > 0`),
    check('chk_product_units_sell_price_positive', sql`${table.sellPrice} > 0`),
    check(
      'chk_product_units_original_price',
      sql`${table.originalPrice} IS NULL OR ${table.originalPrice} > ${table.sellPrice}`,
    ),
  ],
);

export const productCodes = pgTable(
  'product_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productUnitId: uuid('product_unit_id')
      .notNull()
      .references(() => productUnits.id, { onDelete: 'restrict' }),
    code: varchar('code', { length: 128 }).notNull(),
    codeType: varchar('code_type', { length: 24 }).notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_product_codes_active_code')
      .on(table.code)
      .where(sql`${table.isActive} = true`),
    index('idx_product_codes_unit').on(table.productUnitId),
    check(
      'chk_product_codes_trimmed_non_empty',
      sql`${table.code} = TRIM(${table.code}) AND LENGTH(${table.code}) > 0`,
    ),
    check('chk_product_codes_type', sql`${table.codeType} IN ('FACTORY_BARCODE', 'INTERNAL_QR')`),
  ],
);

export const priceHistories = pgTable(
  'price_histories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productUnitId: uuid('product_unit_id')
      .notNull()
      .references(() => productUnits.id, { onDelete: 'restrict' }),
    oldSellPrice: bigint('old_sell_price', { mode: 'number' }).notNull(),
    newSellPrice: bigint('new_sell_price', { mode: 'number' }).notNull(),
    oldOriginalPrice: bigint('old_original_price', { mode: 'number' }),
    newOriginalPrice: bigint('new_original_price', { mode: 'number' }),
    reason: text('reason').notNull(),
    changedBy: uuid('changed_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_price_histories_unit_created').on(table.productUnitId, desc(table.createdAt)),
    check('chk_price_histories_old_sell_positive', sql`${table.oldSellPrice} > 0`),
    check('chk_price_histories_new_sell_positive', sql`${table.newSellPrice} > 0`),
    check(
      'chk_price_histories_old_orig_positive',
      sql`${table.oldOriginalPrice} IS NULL OR ${table.oldOriginalPrice} > 0`,
    ),
    check(
      'chk_price_histories_new_orig_positive',
      sql`${table.newOriginalPrice} IS NULL OR ${table.newOriginalPrice} > 0`,
    ),
    check('chk_price_histories_reason_non_empty', sql`LENGTH(TRIM(${table.reason})) > 0`),
  ],
);
