import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { rollbackBatch2OnDisposableDb } from '../migrator.js';

function loadLocalEnvIfPresent(): void {
  const envPath = resolve(import.meta.dirname, '../../../.env');
  if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
  }
}

async function main(): Promise<void> {
  loadLocalEnvIfPresent();

  if (process.env.NODE_ENV !== 'test') {
    process.stderr.write(
      'Rollback blocked: NODE_ENV must be "test" to run db:rollback:batch2.\n',
    );
    process.exit(1);
  }

  if (process.env.ALLOW_DESTRUCTIVE_DB_ROLLBACK !== 'true') {
    process.stderr.write(
      'Rollback blocked: set ALLOW_DESTRUCTIVE_DB_ROLLBACK=true explicitly for a disposable test database.\n',
    );
    process.exit(1);
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    process.stderr.write('DATABASE_URL is required to run rollback.\n');
    process.exit(1);
  }

  await rollbackBatch2OnDisposableDb(databaseUrl);
  process.stdout.write(
    JSON.stringify({
      event: 'database_batch2_rolled_back',
      timestamp: new Date().toISOString(),
    }) + '\n',
  );
}

main().catch((error: unknown) => {
  process.stderr.write(
    JSON.stringify({
      event: 'database_batch2_rollback_failed',
      message: error instanceof Error ? error.message : 'Unknown rollback error',
      timestamp: new Date().toISOString(),
    }) + '\n',
  );
  process.exit(1);
});
