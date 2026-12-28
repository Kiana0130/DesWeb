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
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { products, productUnits } from './catalog.schema.js';
import { devices } from './devices.schema.js';
import { users } from './users.schema.js';

export const sales = pgTable(
  'sales',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    receiptNumber: varchar('receipt_number', { length: 48 }).notNull().unique(),
    cashierId: uuid('cashier_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'restrict' }),
    status: varchar('status', { length: 24 }).notNull().default('COMPLETED'),
    paymentStatus: varchar('payment_status', { length: 24 }).notNull().default('paid'),
    subtotalAmount: bigint('subtotal_amount', { mode: 'number' }).notNull(),
    discountOverrideTotal: bigint('discount_override_total', { mode: 'number' })
      .notNull()
      .default(0),
    totalAmount: bigint('total_amount', { mode: 'number' }).notNull(),
    totalCostAmount: bigint('total_cost_amount', { mode: 'number' }).notNull(),
    grossProfitEstimate: bigint('gross_profit_estimate', { mode: 'number' }).notNull(),
    note: text('note'),
    completedAt: timestamp('completed_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_sales_completed_at').on(desc(table.completedAt)),
    index('idx_sales_cashier_time').on(table.cashierId, desc(table.completedAt)),
    index('idx_sales_device_time').on(table.deviceId, desc(table.completedAt)),
    check(
      'chk_sales_status',
      sql`${table.status} IN ('COMPLETED', 'PARTIALLY_RETURNED', 'FULLY_RETURNED', 'REVERSED')`,
    ),
    check(
      'chk_sales_payment_status',
      sql`${table.paymentStatus} IN ('paid', 'partially_refunded', 'refunded')`,
    ),
    check(
      'chk_sales_amounts',
      sql`${table.subtotalAmount} > 0 AND ${table.totalAmount} > 0 AND ${table.totalCostAmount} >= 0 AND ${table.grossProfitEstimate} = ${table.totalAmount} - ${table.totalCostAmount}`,
    ),
  ],
);

export const saleItems = pgTable(
  'sale_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    saleId: uuid('sale_id')
      .notNull()
      .references(() => sales.id, { onDelete: 'restrict' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    productUnitId: uuid('product_unit_id').notNull(),
    stockPoolId: uuid('stock_pool_id').notNull(),
    productNameSnapshot: varchar('product_name_snapshot', { length: 160 }).notNull(),
    unitNameSnapshot: varchar('unit_name_snapshot', { length: 100 }).notNull(),
    codeScannedSnapshot: varchar('code_scanned_snapshot', { length: 128 }),
    qty: numeric('qty', { precision: 14, scale: 3 }).notNull(),
    deductionQtySnapshot: numeric('deduction_qty_snapshot', { precision: 14, scale: 3 }).notNull(),
    baseQtyDeducted: numeric('base_qty_deducted', { precision: 14, scale: 3 }).notNull(),
    defaultUnitPrice: bigint('default_unit_price', { mode: 'number' }).notNull(),
    finalUnitPrice: bigint('final_unit_price', { mode: 'number' }).notNull(),
    isPriceOverridden: boolean('is_price_overridden').notNull().default(false),
    overrideReason: text('override_reason'),
    overrideApprovedBy: uuid('override_approved_by').references(() => users.id, {
      onDelete: 'restrict',
    }),
    overrideApprovedAt: timestamp('override_approved_at', { withTimezone: true }),
    overrideApprovalMethod: varchar('override_approval_method', { length: 32 }),
    avgUnitCostSnapshot: numeric('avg_unit_cost_snapshot', { precision: 16, scale: 4 }).notNull(),
    lineCostTotal: bigint('line_cost_total', { mode: 'number' }).notNull(),
    lineSubtotal: bigint('line_subtotal', { mode: 'number' }).notNull(),
  },
  (table) => [
    foreignKey({
      name: 'fk_sale_items_product_unit_full',
      columns: [table.productUnitId, table.productId, table.stockPoolId],
      foreignColumns: [productUnits.id, productUnits.productId, productUnits.stockPoolId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    unique('uq_sale_items_id_sale').on(table.id, table.saleId),
    index('idx_sale_items_sale').on(table.saleId),
    index('idx_sale_items_product').on(table.productId, table.productUnitId),
    check(
      'chk_sale_items_qty_positive',
      sql`${table.qty} > 0 AND ${table.deductionQtySnapshot} > 0 AND ${table.baseQtyDeducted} > 0`,
    ),
    check(
      'chk_sale_items_prices_positive',
      sql`${table.defaultUnitPrice} > 0 AND ${table.finalUnitPrice} > 0 AND ${table.lineSubtotal} > 0`,
    ),
    check(
      'chk_sale_items_costs_non_negative',
      sql`${table.avgUnitCostSnapshot} >= 0 AND ${table.lineCostTotal} >= 0`,
    ),
    check(
      'chk_sale_items_override_reason',
      sql`NOT ${table.isPriceOverridden} OR LENGTH(TRIM(COALESCE(${table.overrideReason}, ''))) > 0`,
    ),
    check(
      'chk_sale_items_approval_method',
      sql`${table.overrideApprovalMethod} IS NULL OR ${table.overrideApprovalMethod} IN ('OWNER_PIN')`,
    ),
  ],
);

export const saleReturns = pgTable(
  'sale_returns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    returnNumber: varchar('return_number', { length: 48 }).notNull().unique(),
    saleId: uuid('sale_id')
      .notNull()
      .references(() => sales.id, { onDelete: 'restrict' }),
    returnType: varchar('return_type', { length: 24 }).notNull(),
    reason: text('reason').notNull(),
    totalRefundAmount: bigint('total_refund_amount', { mode: 'number' }).notNull(),
    restockItems: boolean('restock_items').notNull().default(true),
    requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'restrict' }),
    authorizedBy: uuid('authorized_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    authorizedAt: timestamp('authorized_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_sale_returns_id_sale').on(table.id, table.saleId),
    index('idx_sale_returns_sale').on(table.saleId, desc(table.createdAt)),
    check(
      'chk_sale_returns_type',
      sql`${table.returnType} IN ('PARTIAL_RETURN', 'FULL_RETURN', 'REVERSAL')`,
    ),
    check('chk_sale_returns_reason_non_empty', sql`LENGTH(TRIM(${table.reason})) > 0`),
    check('chk_sale_returns_refund_non_negative', sql`${table.totalRefundAmount} >= 0`),
  ],
);

export const saleReturnItems = pgTable(
  'sale_return_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    saleReturnId: uuid('sale_return_id').notNull(),
    saleId: uuid('sale_id').notNull(),
    saleItemId: uuid('sale_item_id').notNull(),
    qtyReturned: numeric('qty_returned', { precision: 14, scale: 3 }).notNull(),
    baseQtyRestocked: numeric('base_qty_restocked', { precision: 14, scale: 3 }).notNull(),
    refundLineAmount: bigint('refund_line_amount', { mode: 'number' }).notNull(),
    restockCondition: varchar('restock_condition', { length: 24 }).notNull(),
  },
  (table) => [
    foreignKey({
      name: 'fk_sale_return_items_return_sale',
      columns: [table.saleReturnId, table.saleId],
      foreignColumns: [saleReturns.id, saleReturns.saleId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'fk_sale_return_items_item_sale',
      columns: [table.saleItemId, table.saleId],
      foreignColumns: [saleItems.id, saleItems.saleId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('idx_sale_return_items_return').on(table.saleReturnId),
    index('idx_sale_return_items_sale_item').on(table.saleItemId),
    check(
      'chk_sale_return_items_qty',
      sql`${table.qtyReturned} > 0 AND ${table.baseQtyRestocked} >= 0 AND ${table.refundLineAmount} >= 0`,
    ),
    check(
      'chk_sale_return_items_condition',
      sql`${table.restockCondition} IN ('GOOD_RESTOCK', 'DAMAGED_NO_RESTOCK')`,
    ),
    check(
      'chk_sale_return_items_restock_alignment',
      sql`(${table.restockCondition} = 'GOOD_RESTOCK' AND ${table.baseQtyRestocked} > 0) OR (${table.restockCondition} = 'DAMAGED_NO_RESTOCK' AND ${table.baseQtyRestocked} = 0)`,
    ),
  ],
);
