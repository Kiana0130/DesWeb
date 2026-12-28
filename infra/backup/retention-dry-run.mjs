/**
 * Retention Cleanup Dry-Run Reporter — Cahaya Maspul (OPEN-07 PENDING).
 *
 * ATURAN MUTLAK:
 * - Hanya mode DRY-RUN (read-only). TIDAK PERNAH menjalankan DELETE.
 * - Hanya memeriksa artefak teknis yang sudah kedaluwarsa (`idempotency_records`,
 *   `refresh_tokens`, `owner_approval_token_consumptions`).
 * - Data historis operasional (`sales`, `payments`, `stock_movements`, `price_histories`,
 *   `audit_logs`, `web_orders`, `purchases`) DILINDUNGI dan tidak pernah menjadi kandidat hapus.
 */
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = resolve(__dirname, '../..');
const apiRequire = createRequire(resolve(repoRoot, 'apps/api/package.json'));
const { Pool } = apiRequire('pg');

const PROTECTED_TABLES = [
  'sales',
  'sale_items',
  'sale_returns',
  'sale_return_items',
  'payments',
  'stock_movements',
  'price_histories',
  'audit_logs',
  'web_orders',
  'web_order_items',
  'purchases',
  'purchase_items',
];

export async function runRetentionDryRun({
  databaseUrl,
  idempotencyDays = 30,
  refreshTokensDays = 30,
  approvalTokensDays = 30,
}) {
  if (!databaseUrl) throw new Error('DATABASE_URL wajib diisi.');

  const pool = new Pool({ connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 5000 });
  try {
    const [idempRes, refreshRes, approvalRes] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS cnt
         FROM idempotency_records
         WHERE expires_at < NOW() - ($1::int || ' days')::interval`,
        [idempotencyDays],
      ),
      pool.query(
        `SELECT COUNT(*)::int AS cnt
         FROM refresh_tokens
         WHERE (revoked_at IS NOT NULL OR expires_at < NOW())
           AND created_at < NOW() - ($1::int || ' days')::interval`,
        [refreshTokensDays],
      ),
      pool.query(
        `SELECT COUNT(*)::int AS cnt
         FROM owner_approval_token_consumptions
         WHERE expires_at < NOW() - ($1::int || ' days')::interval`,
        [approvalTokensDays],
      ),
    ]);

    return {
      dryRun: true,
      destructiveExecutionEnabled: false,
      openDecisionStatus: 'OPEN-07 PENDING (Menunggu keputusan final Owner)',
      evaluatedAt: new Date().toISOString(),
      policyConfigDays: {
        idempotencyRecords: idempotencyDays,
        refreshTokens: refreshTokensDays,
        ownerApprovalConsumptions: approvalTokensDays,
      },
      expiredCandidates: {
        idempotency_records: Number(idempRes.rows[0]?.cnt ?? 0),
        refresh_tokens: Number(refreshRes.rows[0]?.cnt ?? 0),
        owner_approval_token_consumptions: Number(approvalRes.rows[0]?.cnt ?? 0),
      },
      protectedHistoricalTables: PROTECTED_TABLES,
      rowsDeleted: 0,
    };
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
  runRetentionDryRun({
    databaseUrl: process.env.DATABASE_URL,
    idempotencyDays: Number(process.env.RETENTION_IDEMPOTENCY_DAYS || 30),
    refreshTokensDays: Number(process.env.RETENTION_REFRESH_TOKENS_DAYS || 30),
    approvalTokensDays: Number(process.env.RETENTION_APPROVAL_TOKENS_DAYS || 30),
  })
    .then((report) => process.stdout.write(`${JSON.stringify(report, null, 2)}\n`))
    .catch((err) => {
      process.stderr.write(`Retention dry-run failed: ${err?.message ?? err}\n`);
      process.exit(1);
    });
}
