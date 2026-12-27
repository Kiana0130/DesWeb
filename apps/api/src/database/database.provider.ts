import type { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import type { EnvConfig } from '../config/env.schema.js';
import { DRIZZLE_DB, PG_POOL } from './database.constants.js';
import * as schema from './schema/index.js';

export type DrizzleDb = NodePgDatabase<typeof schema>;

export function sanitizeDatabaseError(error: unknown): string {
  if (error && typeof error === 'object') {
    const pgError = error as { code?: unknown; errno?: unknown; syscall?: unknown };
    const parts: string[] = [];
    if (typeof pgError.code === 'string' && pgError.code.length > 0) {
      parts.push(`code=${pgError.code}`);
    }
    if (typeof pgError.syscall === 'string' && pgError.syscall.length > 0) {
      parts.push(`syscall=${pgError.syscall}`);
    }
    if (parts.length > 0) {
      return `PostgreSQL connection error (${parts.join(', ')})`;
    }
  }
  return 'PostgreSQL connection error';
}

export const databaseProviders: Provider[] = [
  {
    provide: PG_POOL,
    inject: [ConfigService],
    useFactory: (configService: ConfigService<EnvConfig, true>): Pool => {
      const connectionString = configService.get('DATABASE_URL', { infer: true });

      return new Pool({
        connectionString,
        max: 10,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 3_000,
      });
    },
  },
  {
    provide: DRIZZLE_DB,
    inject: [PG_POOL],
    useFactory: (pool: Pool): DrizzleDb => drizzle(pool, { schema }),
  },
];
