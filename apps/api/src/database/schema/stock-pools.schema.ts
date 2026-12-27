import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  numeric,
  pgTable,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { products } from './catalog.schema.js';

export const stockPools = pgTable(
  'stock_pools',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 100 }).notNull(),
    baseUnit: varchar('base_unit', { length: 32 }).notNull(),
    onHandQty: numeric('on_hand_qty', { precision: 14, scale: 3 }).notNull().default('0'),
    reservedQty: numeric('reserved_qty', { precision: 14, scale: 3 }).notNull().default('0'),
    minStockQty: numeric('min_stock_qty', { precision: 14, scale: 3 }).notNull().default('0'),
    targetStockQty: numeric('target_stock_qty', { precision: 14, scale: 3 }).notNull().default('0'),
    avgUnitCost: numeric('avg_unit_cost', { precision: 16, scale: 4 }).notNull().default('0'),
    lastMovementSeq: bigint('last_movement_seq', { mode: 'number' }).notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_stock_pools_product_name').on(table.productId, table.name),
    unique('uq_stock_pools_id_product').on(table.id, table.productId),
    index('idx_stock_pools_product').on(table.productId),
    index('idx_stock_pools_low_stock')
      .on(sql`(${table.onHandQty} - ${table.reservedQty})`, table.minStockQty)
      .where(sql`${table.isActive} = true`),
    check('chk_stock_pools_name_non_empty', sql`LENGTH(TRIM(${table.name})) > 0`),
    check('chk_stock_pools_base_unit_non_empty', sql`LENGTH(TRIM(${table.baseUnit})) > 0`),
    check('chk_stock_pools_on_hand_non_negative', sql`${table.onHandQty} >= 0`),
    check(
      'chk_stock_pools_reserved_bounds',
      sql`${table.reservedQty} >= 0 AND ${table.reservedQty} <= ${table.onHandQty}`,
    ),
    check('chk_stock_pools_min_non_negative', sql`${table.minStockQty} >= 0`),
    check('chk_stock_pools_target_gte_min', sql`${table.targetStockQty} >= ${table.minStockQty}`),
    check('chk_stock_pools_avg_cost_non_negative', sql`${table.avgUnitCost} >= 0`),
    check('chk_stock_pools_last_seq_non_negative', sql`${table.lastMovementSeq} >= 0`),
  ],
);
