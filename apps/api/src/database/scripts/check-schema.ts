import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { checkSchema } from '../migrator.js';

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
    process.stderr.write('DATABASE_URL is required to check database schema.\n');
    process.exit(1);
  }

  const report = await checkSchema(databaseUrl);
  process.stdout.write(JSON.stringify({ event: 'database_schema_check', ...report }) + '\n');

  if (
    !report.connected ||
    report.missingTables.length > 0 ||
    report.missingBatch2Tables.length > 0 ||
    !report.pgTrgmEnabled ||
    !report.compositeFkPresent ||
    report.missingBatch2CompositeFks.length > 0
  ) {
    process.exit(1);
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    JSON.stringify({
      event: 'database_schema_check_failed',
      message: error instanceof Error ? error.message : 'Unknown check error',
      timestamp: new Date().toISOString(),
    }) + '\n',
  );
  process.exit(1);
});
