import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { products } from './catalog.schema.js';
import { users } from './users.schema.js';

export const SHOPPING_SOURCE_CHANNELS = ['BENGALON', 'SANGATTA', 'SALES_AGENT', 'OTHER'] as const;
export type ShoppingSourceChannel = (typeof SHOPPING_SOURCE_CHANNELS)[number];

export const shoppingNotes = pgTable(
  'shopping_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
    itemName: varchar('item_name', { length: 200 }).notNull(),
    qtyLabel: varchar('qty_label', { length: 80 }).notNull(),
    sourceChannel: varchar('source_channel', { length: 24 }).notNull().default('BENGALON'),
    supplierOrNote: varchar('supplier_or_note', { length: 300 }),
    isBought: boolean('is_bought').notNull().default(false),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    checkedBy: uuid('checked_by').references(() => users.id),
    checkedAt: timestamp('checked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_shopping_notes_status_channel').on(
      table.isBought,
      table.sourceChannel,
      table.updatedAt,
    ),
    check(
      'chk_shopping_notes_channel',
      sql`${table.sourceChannel} IN ('BENGALON', 'SANGATTA', 'SALES_AGENT', 'OTHER')`,
    ),
  ],
);
