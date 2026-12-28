import { sql } from 'drizzle-orm';
import {
  char,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const idempotencyRecords = pgTable(
  'idempotency_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scope: varchar('scope', { length: 100 }).notNull(),
    actorScope: varchar('actor_scope', { length: 128 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 64 }).notNull(),
    requestHash: char('request_hash', { length: 64 }).notNull(),
    status: varchar('status', { length: 16 }).notNull(),
    responseStatusCode: integer('response_status_code'),
    responseBody: jsonb('response_body'),
    resourceType: varchar('resource_type', { length: 32 }),
    resourceId: uuid('resource_id'),
    lockedUntil: timestamp('locked_until', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    unique('uq_idempotency_scope_actor_key').on(
      table.scope,
      table.actorScope,
      table.idempotencyKey,
    ),
    index('idx_idempotency_expires').on(table.expiresAt),
    index('idx_idempotency_processing_lease')
      .on(table.lockedUntil)
      .where(sql`${table.status} = 'PROCESSING'`),
    check('chk_idempotency_status', sql`${table.status} IN ('PROCESSING', 'COMPLETED')`),
    check(
      'chk_idempotency_resource_type',
      sql`${table.resourceType} IS NULL OR ${table.resourceType} IN ('SALE', 'SALE_RETURN', 'WEB_ORDER', 'STOCK_OPENING', 'STOCK_ADJUSTMENT', 'PACKAGE_BREAK', 'PURCHASE', 'PAYMENT')`,
    ),
    check(
      'chk_idempotency_completed_fields',
      sql`(${table.status} = 'COMPLETED' AND ${table.responseStatusCode} IS NOT NULL AND ${table.responseBody} IS NOT NULL AND ${table.resourceType} IS NOT NULL AND ${table.resourceId} IS NOT NULL) OR (${table.status} = 'PROCESSING')`,
    ),
  ],
);
