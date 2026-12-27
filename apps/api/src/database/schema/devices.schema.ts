import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  char,
  check,
  index,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { users } from './users.schema.js';

export const devices = pgTable(
  'devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    deviceIdentifier: uuid('device_identifier').notNull().unique(),
    name: varchar('name', { length: 120 }).notNull(),
    platform: varchar('platform', { length: 16 }).notNull().default('ANDROID'),
    osVersion: varchar('os_version', { length: 32 }),
    appVersion: varchar('app_version', { length: 32 }),
    status: varchar('status', { length: 16 }).notNull().default('PENDING'),
    registeredBy: uuid('registered_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'restrict' }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_devices_active_partial')
      .on(table.status)
      .where(sql`${table.status} = 'ACTIVE'`),
    check('chk_devices_name_non_empty', sql`LENGTH(TRIM(${table.name})) > 0`),
    check('chk_devices_platform', sql`${table.platform} IN ('ANDROID')`),
    check('chk_devices_status', sql`${table.status} IN ('PENDING', 'ACTIVE', 'REVOKED')`),
  ],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    deviceId: uuid('device_id').references(() => devices.id, { onDelete: 'restrict' }),
    tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    replacedByTokenId: uuid('replaced_by_token_id').references(
      (): AnyPgColumn => refreshTokens.id,
      { onDelete: 'restrict' },
    ),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_refresh_tokens_user_device_active')
      .on(table.userId, table.deviceId)
      .where(sql`${table.revokedAt} IS NULL`),
    index('idx_refresh_tokens_expires').on(table.expiresAt),
  ],
);
