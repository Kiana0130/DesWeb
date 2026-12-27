import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import type { Pool } from 'pg';

import { PG_POOL } from './database.constants.js';
import { sanitizeDatabaseError } from './database.provider.js';

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);
  private poolClosed = false;

  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async assertConnection(): Promise<void> {
    try {
      await this.pool.query('SELECT 1');
    } catch (error: unknown) {
      const safeMessage = sanitizeDatabaseError(error);
      this.logger.error({
        event: 'database_connection_failed',
        reason: safeMessage,
      });
      // eslint-disable-next-line preserve-caught-error -- intentionally omit raw pg error to prevent leaking credentials or connection URI
      throw new Error(safeMessage);
    }
  }

  async isHealthy(): Promise<boolean> {
    if (this.poolClosed) {
      return false;
    }

    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch (error: unknown) {
      this.logger.warn({
        event: 'database_readiness_check_failed',
        reason: sanitizeDatabaseError(error),
      });
      return false;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.poolClosed) {
      return;
    }
    this.poolClosed = true;
    await this.pool.end();
    this.logger.log({ event: 'database_pool_closed' });
  }
}
