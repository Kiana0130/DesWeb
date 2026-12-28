import { sql } from 'drizzle-orm';
import { bigint, check, index, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

import { productUnits } from './catalog.schema.js';
import { devices } from './devices.schema.js';
import { sales } from './sales.schema.js';
import { users } from './users.schema.js';

export const ownerApprovalTokenConsumptions = pgTable(
  'owner_approval_token_consumptions',
  {
    jti: uuid('jti').primaryKey(),
    approverId: uuid('approver_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    cashierId: uuid('cashier_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'restrict' }),
    productUnitId: uuid('product_unit_id')
      .notNull()
      .references(() => productUnits.id, { onDelete: 'restrict' }),
    finalUnitPrice: bigint('final_unit_price', { mode: 'number' }).notNull(),
    saleId: uuid('sale_id').references(() => sales.id, { onDelete: 'restrict' }),
    consumedAt: timestamp('consumed_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('idx_owner_approval_consumptions_expires').on(table.expiresAt),
    index('idx_owner_approval_consumptions_sale').on(table.saleId),
    check('chk_owner_approval_consumptions_price_positive', sql`${table.finalUnitPrice} > 0`),
  ],
);
