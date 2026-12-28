/**
 * Real-backend test harness for Flutter Mobile POS integration tests (Fase 4).
 *
 * - Reads DATABASE_URL from apps/api/.env (does NOT modify apps/api/ or dev DB).
 * - Creates a disposable PostgreSQL 16 database `cahaya_maspul_mobile_it_<hex>`.
 * - Runs all compiled migrations (Batch 1, Batch 2, 0002 approval token table).
 * - Bootstraps initial Owner account via compiled bootstrapInitialOwner().
 * - Spawns compiled `node apps/api/dist/main.js` on an ephemeral localhost port.
 * - Prints one JSON line `{"ready":true,"baseUrl":...}` to stdout when /health/ready == 200.
 * - Cleans up child API process and drops the disposable DB on SIGTERM/SIGINT/stdin EOF.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = resolve(__dirname, '../../../..');
const apiRoot = resolve(repoRoot, 'apps/api');

const apiRequire = createRequire(resolve(apiRoot, 'package.json'));
const { Pool } = apiRequire('pg');

const { runMigrations } = await import(
  pathToFileURL(resolve(apiRoot, 'dist/database/migrator.js')).href
);
const { bootstrapInitialOwner } = await import(
  pathToFileURL(resolve(apiRoot, 'dist/bootstrap/bootstrap-owner.service.js')).href
);

function resolveBaseDatabaseUrl() {
  const apiEnvPath = resolve(apiRoot, '.env');
  if (existsSync(apiEnvPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(apiEnvPath);
  }
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('DATABASE_URL tidak ditemukan pada apps/api/.env atau environment.');
  }
  return url;
}

function withDatabaseName(baseUrl, dbName) {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

function pickFreePort() {
  return new Promise((resolvePort, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolvePort(port));
    });
  });
}

async function waitForHealthReady(baseUrl, getApiOutput, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let lastStatus = 'no-response';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/health/ready`);
      lastStatus = `${res.status}: ${await res.text()}`;
      if (res.status === 200) return;
    } catch (err) {
      lastStatus = err?.message ?? String(err);
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(
    `API tidak siap dalam ${timeoutMs}ms di ${baseUrl}/health/ready (last=${lastStatus})\nAPI output:\n${getApiOutput()}`,
  );
}

const baseUrlDb = resolveBaseDatabaseUrl();
const adminDbUrl = withDatabaseName(baseUrlDb, 'postgres');
const disposableDbName = `cahaya_maspul_mobile_it_${randomBytes(4).toString('hex')}`;
const disposableDbUrl = withDatabaseName(baseUrlDb, disposableDbName);

const ownerUsername = 'owner_mobile_it';
const ownerPassword = 'OwnerMobilePassword#2026';

let adminPool = null;
let apiChild = null;
let cleaningUp = false;
let restarting = false;

async function stopApiChild() {
  if (!apiChild || apiChild.killed) return;
  const child = apiChild;
  apiChild = null;
  child.kill('SIGTERM');
  await new Promise((r) => {
    const t = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      r();
    }, 5000);
    child.once('exit', () => {
      clearTimeout(t);
      r();
    });
  });
}

async function cleanup(exitCode = 0) {
  if (cleaningUp) return;
  cleaningUp = true;

  try {
    await stopApiChild();
  } catch {
    // ignore
  }

  try {
    if (adminPool) {
      await adminPool.query(
        'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
        [disposableDbName],
      );
      await adminPool.query(`DROP DATABASE IF EXISTS "${disposableDbName}"`);
      await adminPool.end();
    }
  } catch (err) {
    process.stderr.write(`Cleanup error: ${err?.message ?? err}\n`);
  }

  process.exit(exitCode);
}

process.on('SIGTERM', () => void cleanup(0));
process.on('SIGINT', () => void cleanup(0));

try {
  adminPool = new Pool({
    connectionString: adminDbUrl,
    max: 2,
    connectionTimeoutMillis: 5000,
  });

  await adminPool.query(`CREATE DATABASE "${disposableDbName}"`);
  await runMigrations(disposableDbUrl);
  await bootstrapInitialOwner(disposableDbUrl, {
    username: ownerUsername,
    fullName: 'Owner Cahaya Maspul',
    password: ownerPassword,
  });

  const port = await pickFreePort();
  const apiBaseUrl = `http://127.0.0.1:${port}/api/v1`;

  async function spawnApi() {
    let apiOutput = '';
    const child = spawn(process.execPath, [resolve(apiRoot, 'dist/main.js')], {
      cwd: apiRoot,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: String(port),
        CORS_ORIGINS: 'http://localhost:5173',
        DATABASE_URL: disposableDbUrl,
        JWT_SECRET: 'mobile_pos_real_backend_it_jwt_secret_minimum_32_chars',
        JWT_ACCESS_TTL_SECONDS: '900',
        REFRESH_TOKEN_TTL_DAYS: '14',
        LOGIN_RATE_LIMIT_TTL_SECONDS: '60',
        LOGIN_RATE_LIMIT_MAX: '500',
        S3_ENDPOINT: process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000',
        S3_REGION: process.env.S3_REGION ?? 'us-east-1',
        S3_ACCESS_KEY: process.env.S3_ACCESS_KEY ?? 'test_key',
        S3_SECRET_KEY: process.env.S3_SECRET_KEY ?? 'test_secret',
        S3_BUCKET: process.env.S3_BUCKET ?? 'cahaya-maspul-media',
        S3_FORCE_PATH_STYLE: process.env.S3_FORCE_PATH_STYLE ?? 'true',
        S3_SIGNED_URL_TTL_SECONDS: process.env.S3_SIGNED_URL_TTL_SECONDS ?? '900',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    apiChild = child;

    child.stdout.on('data', (chunk) => {
      apiOutput += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      apiOutput += chunk.toString();
    });

    child.once('exit', (code) => {
      if (!cleaningUp && !restarting) {
        process.stderr.write(`API child exited unexpectedly (${code}): ${apiOutput}\n`);
        void cleanup(1);
      }
    });

    await waitForHealthReady(apiBaseUrl, () => apiOutput);
  }

  await spawnApi();

  // Dukungan perintah RESTART via stdin untuk uji ketahanan server restart nyata
  let stdinBuf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', async (chunk) => {
    stdinBuf += chunk;
    const lines = stdinBuf.split('\n');
    stdinBuf = lines.pop() ?? '';
    for (const line of lines) {
      if (line.trim() === 'RESTART') {
        restarting = true;
        try {
          await stopApiChild();
          await spawnApi();
          restarting = false;
          process.stdout.write(`${JSON.stringify({ restarted: true, baseUrl: apiBaseUrl })}\n`);
        } catch (err) {
          restarting = false;
          process.stderr.write(`Restart failed: ${err?.stack ?? err}\n`);
          await cleanup(1);
        }
      }
    }
  });

  process.stdout.write(
    `${JSON.stringify({
      ready: true,
      baseUrl: apiBaseUrl,
      dbName: disposableDbName,
      ownerUsername,
      ownerPassword,
    })}\n`,
  );
} catch (err) {
  process.stderr.write(`Harness startup failed: ${err?.stack ?? err}\n`);
  await cleanup(1);
}
