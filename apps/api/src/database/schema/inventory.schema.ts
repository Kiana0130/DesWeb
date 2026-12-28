import { desc, sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { products, productUnits } from './catalog.schema.js';
import { devices } from './devices.schema.js';
import { stockPools } from './stock-pools.schema.js';
import { users } from './users.schema.js';

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    stockPoolId: uuid('stock_pool_id')
      .notNull()
      .references(() => stockPools.id, { onDelete: 'restrict' }),
    poolSeq: bigint('pool_seq', { mode: 'number' }).notNull(),
    movementType: varchar('movement_type', { length: 32 }).notNull(),
    qtyDelta: numeric('qty_delta', { precision: 14, scale: 3 }).notNull(),
    reservedDelta: numeric('reserved_delta', { precision: 14, scale: 3 }).notNull().default('0'),
    onHandBefore: numeric('on_hand_before', { precision: 14, scale: 3 }).notNull(),
    onHandAfter: numeric('on_hand_after', { precision: 14, scale: 3 }).notNull(),
    reservedBefore: numeric('reserved_before', { precision: 14, scale: 3 }).notNull(),
    reservedAfter: numeric('reserved_after', { precision: 14, scale: 3 }).notNull(),
    unitCostSnapshot: numeric('unit_cost_snapshot', { precision: 16, scale: 4 })
      .notNull()
      .default('0'),
    avgCostBefore: numeric('avg_cost_before', { precision: 16, scale: 4 }).notNull(),
    avgCostAfter: numeric('avg_cost_after', { precision: 16, scale: 4 }).notNull(),
    referenceType: varchar('reference_type', { length: 32 }).notNull(),
    referenceId: uuid('reference_id').notNull(),
    reason: text('reason'),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'restrict' }),
    deviceId: uuid('device_id').references(() => devices.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_stock_movements_pool_seq').on(table.stockPoolId, table.poolSeq),
    index('idx_stock_movements_pool_seq').on(table.stockPoolId, desc(table.poolSeq)),
    index('idx_stock_movements_pool_time').on(table.stockPoolId, desc(table.createdAt)),
    index('idx_stock_movements_ref').on(table.referenceType, table.referenceId),
    check('chk_stock_movements_pool_seq_positive', sql`${table.poolSeq} >= 1`),
    check(
      'chk_stock_movements_type',
      sql`${table.movementType} IN ('OPENING_BALANCE', 'PURCHASE_IN', 'SALE_OUT', 'SALE_RETURN_IN', 'PACKAGE_BREAK_OUT', 'PACKAGE_BREAK_IN', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'WEB_ORDER_RESERVE', 'WEB_ORDER_RELEASE', 'WEB_ORDER_FULFILL')`,
    ),
    check(
      'chk_stock_movements_ref_type',
      sql`${table.referenceType} IN ('OPENING', 'PURCHASE', 'SALE', 'SALE_RETURN', 'PACKAGE_BREAK', 'ADJUSTMENT', 'WEB_ORDER')`,
    ),
    check(
      'chk_stock_movements_on_hand_math',
      sql`${table.onHandBefore} >= 0 AND ${table.onHandAfter} = ${table.onHandBefore} + ${table.qtyDelta} AND ${table.onHandAfter} >= 0`,
    ),
    check(
      'chk_stock_movements_reserved_math',
      sql`${table.reservedBefore} >= 0 AND ${table.reservedAfter} = ${table.reservedBefore} + ${table.reservedDelta} AND ${table.reservedAfter} >= 0 AND ${table.reservedAfter} <= ${table.onHandAfter}`,
    ),
    check(
      'chk_stock_movements_costs_non_negative',
      sql`${table.unitCostSnapshot} >= 0 AND ${table.avgCostBefore} >= 0 AND ${table.avgCostAfter} >= 0`,
    ),
  ],
);

export const packageBreaks = pgTable(
  'package_breaks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    sourcePoolId: uuid('source_pool_id').notNull(),
    targetPoolId: uuid('target_pool_id').notNull(),
    sourceQtyDeducted: numeric('source_qty_deducted', { precision: 14, scale: 3 }).notNull(),
    conversionFactor: numeric('conversion_factor', { precision: 14, scale: 3 }).notNull(),
    targetQtyAdded: numeric('target_qty_added', { precision: 14, scale: 3 }).notNull(),
    transferredUnitCost: numeric('transferred_unit_cost', { precision: 16, scale: 4 }).notNull(),
    note: text('note'),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'fk_package_breaks_source_pool_product',
      columns: [table.sourcePoolId, table.productId],
      foreignColumns: [stockPools.id, stockPools.productId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'fk_package_breaks_target_pool_product',
      columns: [table.targetPoolId, table.productId],
      foreignColumns: [stockPools.id, stockPools.productId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('idx_package_breaks_product_time').on(table.productId, desc(table.createdAt)),
    check('chk_package_breaks_distinct_pools', sql`${table.sourcePoolId} <> ${table.targetPoolId}`),
    check(
      'chk_package_breaks_qty_conversion',
      sql`${table.sourceQtyDeducted} > 0 AND ${table.conversionFactor} > 0 AND ${table.targetQtyAdded} = ROUND(${table.sourceQtyDeducted} * ${table.conversionFactor}, 3)`,
    ),
    check('chk_package_breaks_cost_non_negative', sql`${table.transferredUnitCost} >= 0`),
  ],
);

export const purchases = pgTable(
  'purchases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    purchaseNumber: varchar('purchase_number', { length: 48 }).notNull().unique(),
    supplierName: varchar('supplier_name', { length: 160 }).notNull(),
    status: varchar('status', { length: 16 }).notNull().default('DRAFT'),
    totalCost: bigint('total_cost', { mode: 'number' }).notNull().default(0),
    note: text('note'),
    receivedAt: timestamp('received_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    receivedBy: uuid('received_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_purchases_status_created').on(table.status, desc(table.createdAt)),
    check('chk_purchases_supplier_non_empty', sql`LENGTH(TRIM(${table.supplierName})) > 0`),
    check('chk_purchases_status', sql`${table.status} IN ('DRAFT', 'RECEIVED', 'CANCELLED')`),
    check('chk_purchases_total_cost_non_negative', sql`${table.totalCost} >= 0`),
    check(
      'chk_purchases_received_fields',
      sql`(${table.status} = 'RECEIVED' AND ${table.receivedAt} IS NOT NULL AND ${table.receivedBy} IS NOT NULL) OR (${table.status} <> 'RECEIVED' AND ${table.receivedAt} IS NULL AND ${table.receivedBy} IS NULL)`,
    ),
  ],
);

export const purchaseItems = pgTable(
  'purchase_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    purchaseId: uuid('purchase_id')
      .notNull()
      .references(() => purchases.id, { onDelete: 'restrict' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    stockPoolId: uuid('stock_pool_id').notNull(),
    productUnitId: uuid('product_unit_id'),
    purchaseUnitLabel: varchar('purchase_unit_label', { length: 64 }).notNull(),
    qtyReceived: numeric('qty_received', { precision: 14, scale: 3 }).notNull(),
    baseQtyAdded: numeric('base_qty_added', { precision: 14, scale: 3 }).notNull(),
    lineTotalCost: bigint('line_total_cost', { mode: 'number' }).notNull(),
    unitCostPerBase: numeric('unit_cost_per_base', { precision: 16, scale: 4 }).notNull(),
  },
  (table) => [
    foreignKey({
      name: 'fk_purchase_items_stock_pool_product',
      columns: [table.stockPoolId, table.productId],
      foreignColumns: [stockPools.id, stockPools.productId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'fk_purchase_items_product_unit_full',
      columns: [table.productUnitId, table.productId, table.stockPoolId],
      foreignColumns: [productUnits.id, productUnits.productId, productUnits.stockPoolId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('idx_purchase_items_purchase').on(table.purchaseId),
    index('idx_purchase_items_pool').on(table.stockPoolId),
    check('chk_purchase_items_label_non_empty', sql`LENGTH(TRIM(${table.purchaseUnitLabel})) > 0`),
    check('chk_purchase_items_qty_positive', sql`${table.qtyReceived} > 0 AND ${table.baseQtyAdded} > 0`),
    check(
      'chk_purchase_items_cost_non_negative',
      sql`${table.lineTotalCost} >= 0 AND ${table.unitCostPerBase} >= 0`,
    ),
  ],
);
