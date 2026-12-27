import { desc, sql } from 'drizzle-orm';
import { check, index, jsonb, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';

import { devices } from './devices.schema.js';
import { users } from './users.schema.js';

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'restrict' }),
    actorRole: varchar('actor_role', { length: 32 }),
    deviceId: uuid('device_id').references(() => devices.id, { onDelete: 'restrict' }),
    action: varchar('action', { length: 64 }).notNull(),
    entityType: varchar('entity_type', { length: 64 }).notNull(),
    entityId: uuid('entity_id'),
    beforeData: jsonb('before_data'),
    afterData: jsonb('after_data'),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_audit_logs_created').on(desc(table.createdAt)),
    index('idx_audit_logs_entity').on(table.entityType, table.entityId, desc(table.createdAt)),
    index('idx_audit_logs_actor').on(table.actorId, desc(table.createdAt)),
    index('idx_audit_logs_action').on(table.action, desc(table.createdAt)),
    check('chk_audit_logs_action_non_empty', sql`LENGTH(TRIM(${table.action})) > 0`),
    check('chk_audit_logs_entity_type_non_empty', sql`LENGTH(TRIM(${table.entityType})) > 0`),
  ],
);
