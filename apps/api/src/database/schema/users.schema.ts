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

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    username: varchar('username', { length: 64 }).notNull().unique(),
    fullName: varchar('full_name', { length: 120 }).notNull(),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    pinHash: varchar('pin_hash', { length: 255 }),
    role: varchar('role', { length: 16 }).notNull(),
    isActive: boolean('is_active').notNull().default(true),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_users_role_active').on(table.role, table.isActive),
    check('chk_users_username_lowercase', sql`${table.username} = LOWER(${table.username}) AND LENGTH(TRIM(${table.username})) > 0`),
    check('chk_users_full_name_non_empty', sql`LENGTH(TRIM(${table.fullName})) > 0`),
    check('chk_users_role', sql`${table.role} IN ('OWNER', 'CASHIER')`),
  ],
);
