import { desc, sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { products, productUnits } from './catalog.schema.js';
import { users } from './users.schema.js';

export const webOrders = pgTable(
  'web_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderNumber: varchar('order_number', { length: 48 }).notNull().unique(),
    customerName: varchar('customer_name', { length: 120 }).notNull(),
    customerPhone: varchar('customer_phone', { length: 32 }).notNull(),
    pickupTimeNote: varchar('pickup_time_note', { length: 120 }),
    customerNote: text('customer_note'),
    orderStatus: varchar('order_status', { length: 24 }).notNull().default('baru'),
    paymentStatus: varchar('payment_status', { length: 24 }).notNull().default('unpaid'),
    subtotalAmount: bigint('subtotal_amount', { mode: 'number' }).notNull(),
    totalAmount: bigint('total_amount', { mode: 'number' }).notNull(),
    totalCostAmount: bigint('total_cost_amount', { mode: 'number' }),
    grossProfitEstimate: bigint('gross_profit_estimate', { mode: 'number' }),
    stockReserved: boolean('stock_reserved').notNull().default(false),
    processedBy: uuid('processed_by').references(() => users.id, { onDelete: 'restrict' }),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    completedBy: uuid('completed_by').references(() => users.id, { onDelete: 'restrict' }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'restrict' }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancellationReason: text('cancellation_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_web_orders_status_created').on(table.orderStatus, desc(table.createdAt)),
    index('idx_web_orders_payment_status').on(table.paymentStatus, desc(table.createdAt)),
    index('idx_web_orders_active_reserved')
      .on(table.orderStatus)
      .where(sql`${table.stockReserved} = true`),
    index('idx_web_orders_phone').on(table.customerPhone),
    check('chk_web_orders_customer_non_empty', sql`LENGTH(TRIM(${table.customerName})) > 0 AND LENGTH(TRIM(${table.customerPhone})) > 0`),
    check(
      'chk_web_orders_status',
      sql`${table.orderStatus} IN ('baru', 'diproses', 'siap_diambil', 'selesai', 'dibatalkan')`,
    ),
    check(
      'chk_web_orders_payment_status',
      sql`${table.paymentStatus} IN ('unpaid', 'partially_paid', 'paid', 'partially_refunded', 'refunded')`,
    ),
    check('chk_web_orders_amounts', sql`${table.subtotalAmount} > 0 AND ${table.totalAmount} > 0`),
    check(
      'chk_web_orders_cost_snapshot_on_complete',
      sql`(${table.orderStatus} = 'selesai' AND ${table.totalCostAmount} IS NOT NULL AND ${table.totalCostAmount} >= 0 AND ${table.grossProfitEstimate} IS NOT NULL AND ${table.grossProfitEstimate} = ${table.totalAmount} - ${table.totalCostAmount}) OR (${table.orderStatus} <> 'selesai' AND ${table.totalCostAmount} IS NULL AND ${table.grossProfitEstimate} IS NULL)`,
    ),
    check(
      'chk_web_orders_reservation_state',
      sql`(${table.stockReserved} = true AND ${table.orderStatus} IN ('diproses', 'siap_diambil')) OR (${table.stockReserved} = false AND ${table.orderStatus} IN ('baru', 'selesai', 'dibatalkan'))`,
    ),
  ],
);

export const webOrderItems = pgTable(
  'web_order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    webOrderId: uuid('web_order_id')
      .notNull()
      .references(() => webOrders.id, { onDelete: 'restrict' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    productUnitId: uuid('product_unit_id').notNull(),
    stockPoolId: uuid('stock_pool_id').notNull(),
    productNameSnapshot: varchar('product_name_snapshot', { length: 160 }).notNull(),
    unitNameSnapshot: varchar('unit_name_snapshot', { length: 100 }).notNull(),
    qty: numeric('qty', { precision: 14, scale: 3 }).notNull(),
    deductionQtySnapshot: numeric('deduction_qty_snapshot', { precision: 14, scale: 3 }).notNull(),
    baseQtyRequired: numeric('base_qty_required', { precision: 14, scale: 3 }).notNull(),
    unitPriceSnapshot: bigint('unit_price_snapshot', { mode: 'number' }).notNull(),
    lineSubtotal: bigint('line_subtotal', { mode: 'number' }).notNull(),
    avgUnitCostSnapshot: numeric('avg_unit_cost_snapshot', { precision: 16, scale: 4 }),
    lineCostTotal: bigint('line_cost_total', { mode: 'number' }),
  },
  (table) => [
    foreignKey({
      name: 'fk_web_order_items_product_unit_full',
      columns: [table.productUnitId, table.productId, table.stockPoolId],
      foreignColumns: [productUnits.id, productUnits.productId, productUnits.stockPoolId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('idx_web_order_items_order').on(table.webOrderId),
    index('idx_web_order_items_pool').on(table.stockPoolId),
    check(
      'chk_web_order_items_qty_positive',
      sql`${table.qty} > 0 AND ${table.deductionQtySnapshot} > 0 AND ${table.baseQtyRequired} > 0`,
    ),
    check(
      'chk_web_order_items_price_positive',
      sql`${table.unitPriceSnapshot} > 0 AND ${table.lineSubtotal} > 0`,
    ),
    check(
      'chk_web_order_items_cost_pair',
      sql`(${table.avgUnitCostSnapshot} IS NULL AND ${table.lineCostTotal} IS NULL) OR (${table.avgUnitCostSnapshot} IS NOT NULL AND ${table.avgUnitCostSnapshot} >= 0 AND ${table.lineCostTotal} IS NOT NULL AND ${table.lineCostTotal} >= 0)`,
    ),
  ],
);
