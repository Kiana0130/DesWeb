import { desc, sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { saleReturns, sales } from './sales.schema.js';
import { users } from './users.schema.js';
import { webOrders } from './web-orders.schema.js';

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    saleId: uuid('sale_id').references(() => sales.id, { onDelete: 'restrict' }),
    webOrderId: uuid('web_order_id').references(() => webOrders.id, { onDelete: 'restrict' }),
    saleReturnId: uuid('sale_return_id').references(() => saleReturns.id, { onDelete: 'restrict' }),
    direction: varchar('direction', { length: 8 }).notNull(),
    method: varchar('method', { length: 24 }).notNull(),
    status: varchar('status', { length: 16 }).notNull(),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    tenderedAmount: bigint('tendered_amount', { mode: 'number' }),
    changeAmount: bigint('change_amount', { mode: 'number' }).notNull().default(0),
    externalReference: varchar('external_reference', { length: 128 }),
    note: text('note'),
    recordedBy: uuid('recorded_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    verifiedBy: uuid('verified_by').references(() => users.id, { onDelete: 'restrict' }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_payments_sale').on(table.saleId),
    index('idx_payments_web_order').on(table.webOrderId),
    index('idx_payments_sale_return').on(table.saleReturnId),
    index('idx_payments_ledger_time').on(
      table.status,
      table.direction,
      table.method,
      desc(table.paidAt),
    ),
    check('chk_payments_direction', sql`${table.direction} IN ('IN', 'OUT')`),
    check('chk_payments_method', sql`${table.method} IN ('CASH', 'BANK_TRANSFER', 'QRIS_MANUAL')`),
    check('chk_payments_status', sql`${table.status} IN ('PENDING', 'COMPLETED', 'CANCELLED')`),
    check('chk_payments_amount_positive', sql`${table.amount} > 0`),
    check(
      'chk_payments_single_owner',
      sql`(${table.saleId} IS NOT NULL)::int + (${table.webOrderId} IS NOT NULL)::int + (${table.saleReturnId} IS NOT NULL)::int = 1`,
    ),
    check(
      'chk_payments_direction_owner',
      sql`(${table.direction} = 'IN' AND (${table.saleId} IS NOT NULL OR ${table.webOrderId} IS NOT NULL)) OR (${table.direction} = 'OUT' AND (${table.saleReturnId} IS NOT NULL OR ${table.webOrderId} IS NOT NULL))`,
    ),
    check(
      'chk_payments_cash_tender_change',
      sql`(${table.method} = 'CASH' AND ${table.direction} = 'IN' AND ${table.tenderedAmount} IS NOT NULL AND ${table.tenderedAmount} >= ${table.amount} AND ${table.changeAmount} = ${table.tenderedAmount} - ${table.amount}) OR (NOT (${table.method} = 'CASH' AND ${table.direction} = 'IN') AND ${table.tenderedAmount} IS NULL AND ${table.changeAmount} = 0)`,
    ),
    check(
      'chk_payments_status_timestamps',
      sql`(${table.status} = 'COMPLETED' AND ${table.paidAt} IS NOT NULL AND ${table.cancelledAt} IS NULL) OR (${table.status} = 'CANCELLED' AND ${table.cancelledAt} IS NOT NULL AND ${table.paidAt} IS NULL) OR (${table.status} = 'PENDING' AND ${table.paidAt} IS NULL AND ${table.cancelledAt} IS NULL)`,
    ),
  ],
);
