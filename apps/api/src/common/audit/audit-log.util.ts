import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import * as schema from '../../database/schema/index.js';
import { redactSensitive } from '../logger/app-logger.service.js';

export interface AuditLogInput {
  actorId?: string | null;
  actorRole?: string | null;
  deviceId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  beforeData?: Record<string, unknown> | null;
  afterData?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
}

export async function insertAuditLog(
  db: NodePgDatabase<typeof schema>,
  input: AuditLogInput,
): Promise<void> {
  await db.insert(schema.auditLogs).values({
    actorId: input.actorId ?? null,
    actorRole: input.actorRole ?? null,
    deviceId: input.deviceId ?? null,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    beforeData: input.beforeData != null ? redactSensitive(input.beforeData) : null,
    afterData: input.afterData != null ? redactSensitive(input.afterData) : null,
    metadata: input.metadata != null ? redactSensitive(input.metadata) : null,
  });
}
