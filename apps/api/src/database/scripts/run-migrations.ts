import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { runMigrations } from '../migrator.js';

function loadLocalEnvIfPresent(): void {
  const envPath = resolve(import.meta.dirname, '../../../.env');
  if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
  }
}

async function main(): Promise<void> {
  loadLocalEnvIfPresent();

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    process.stderr.write('DATABASE_URL is required to run migrations.\n');
    process.exit(1);
  }

  await runMigrations(databaseUrl);
  process.stdout.write(
    JSON.stringify({
      event: 'database_migrations_applied',
      timestamp: new Date().toISOString(),
    }) + '\n',
  );
}

main().catch((error: unknown) => {
  process.stderr.write(
    JSON.stringify({
      event: 'database_migrations_failed',
      message: error instanceof Error ? error.message : 'Unknown migration error',
      timestamp: new Date().toISOString(),
    }) + '\n',
  );
  process.exit(1);
});
