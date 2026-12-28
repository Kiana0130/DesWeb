import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { users } from './users.schema.js';

export const storeSettings = pgTable(
  'store_settings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    singletonGuard: boolean('singleton_guard').notNull().default(true).unique(),
    storeName: varchar('store_name', { length: 120 }).notNull(),
    address: text('address'),
    phone: varchar('phone', { length: 32 }),
    whatsapp: varchar('whatsapp', { length: 32 }),
    openingHours: varchar('opening_hours', { length: 120 }),
    mapUrl: text('map_url'),
    mapEmbedUrl: text('map_embed_url'),
    receiptHeader: text('receipt_header'),
    receiptFooter: text('receipt_footer'),
    maxActivePosDevices: integer('max_active_pos_devices').notNull().default(5),
    priceOverridePolicyMode: varchar('price_override_policy_mode', { length: 32 }).default(
      'OWNER_PIN',
    ),
    maxCashierDiscountPct: numeric('max_cashier_discount_pct', { precision: 5, scale: 2 }).default(
      '5.00',
    ),
    maxCashierDiscountAmount: bigint('max_cashier_discount_amount', { mode: 'number' }),
    timezone: varchar('timezone', { length: 64 }).notNull().default('Asia/Makassar'),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_store_settings_singleton', sql`${table.singletonGuard} = true`),
    check('chk_store_settings_max_devices', sql`${table.maxActivePosDevices} >= 1`),
    check(
      'chk_store_settings_discount_pct',
      sql`${table.maxCashierDiscountPct} IS NULL OR (${table.maxCashierDiscountPct} >= 0 AND ${table.maxCashierDiscountPct} <= 100)`,
    ),
    check(
      'chk_store_settings_discount_amount',
      sql`${table.maxCashierDiscountAmount} IS NULL OR ${table.maxCashierDiscountAmount} >= 0`,
    ),
  ],
);
