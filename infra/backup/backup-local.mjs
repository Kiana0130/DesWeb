/**
 * Local Encrypted Backup Tool (PostgreSQL 16 + MinIO Object Storage) — Cahaya Maspul (Fase 6A).
 *
 * Keamanan:
 * - Memakai `pg_dump --format=custom` dengan password via env `PGPASSWORD` (bukan argumen CLI).
 * - Enkripsi AES-256-CBC PBKDF2 (`openssl enc`) dengan kunci dari env `BACKUP_ENCRYPTION_KEY`.
 * - Kunci enkripsi TIDAK PERNAH ditulis ke direktori backup maupun log.
 * - Menghitung checksum SHA-256 untuk dump terenkripsi dan setiap objek MinIO.
 * - Catatan: Backup MinIO lokal pada disk yang sama BUKAN off-site backup produksi (OPEN-01/OPEN-07).
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = resolve(__dirname, '../..');
const apiPkgPath = resolve(repoRoot, 'apps/api/package.json');
const apiRequire = createRequire(apiPkgPath);

const { Pool } = apiRequire('pg');
const { GetObjectCommand, ListObjectsV2Command, S3Client } = apiRequire('@aws-sdk/client-s3');

function runProcess(cmd, args, env) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (c) => {
      stderr += c.toString();
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`${cmd} exited with code ${code}: ${stderr.trim()}`));
    });
  });
}

function sha256Buffer(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function runLocalBackup({
  databaseUrl,
  outputDir,
  encryptionKey,
  s3Config,
}) {
  if (!databaseUrl) throw new Error('DATABASE_URL wajib diisi.');
  if (!outputDir) throw new Error('BACKUP_OUTPUT_DIR wajib diisi.');
  if (!encryptionKey || encryptionKey.length < 16) {
    throw new Error('BACKUP_ENCRYPTION_KEY wajib diisi minimal 16 karakter.');
  }

  await mkdir(outputDir, { recursive: true });
  const parsedDb = new URL(databaseUrl);
  const dbName = parsedDb.pathname.replace(/^\//, '');
  const timestamp = new Date().toISOString();

  // 1. Ambil metadata versi skema & ringkasan jumlah baris (read-only)
  const pool = new Pool({ connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 5000 });
  let migrationsCount = 0;
  const tableCounts = {};
  try {
    const migRes = await pool.query(`
      SELECT CASE
        WHEN to_regclass('drizzle.__drizzle_migrations') IS NULL THEN 0
        ELSE (SELECT COUNT(*)::int FROM drizzle.__drizzle_migrations)
      END AS cnt
    `);
    migrationsCount = Number(migRes.rows[0]?.cnt ?? 0);

    for (const table of [
      'products',
      'stock_pools',
      'stock_movements',
      'sales',
      'sale_items',
      'sale_returns',
      'payments',
      'purchases',
      'web_orders',
      'audit_logs',
    ]) {
      const r = await pool.query(`SELECT COUNT(*)::int AS cnt FROM "${table}"`);
      tableCounts[table] = Number(r.rows[0]?.cnt ?? 0);
    }
  } finally {
    await pool.end();
  }

  // 2. PostgreSQL custom-format dump -> encrypt -> delete plaintext dump immediately
  const rawDumpPath = resolve(outputDir, 'database.dump.tmp');
  const encDumpPath = resolve(outputDir, 'database.dump.enc');

  const pgEnv = {
    ...process.env,
    PGPASSWORD: decodeURIComponent(parsedDb.password),
  };

  await runProcess(
    'pg_dump',
    [
      '--format=custom',
      '--no-owner',
      '--no-acl',
      '-h',
      parsedDb.hostname,
      '-p',
      parsedDb.port || '5432',
      '-U',
      decodeURIComponent(parsedDb.username),
      '-f',
      rawDumpPath,
      dbName,
    ],
    pgEnv,
  );

  try {
    await runProcess(
      'openssl',
      [
        'enc',
        '-aes-256-cbc',
        '-pbkdf2',
        '-iter',
        '200000',
        '-salt',
        '-in',
        rawDumpPath,
        '-out',
        encDumpPath,
        '-pass',
        'env:BACKUP_ENCRYPTION_KEY',
      ],
      { ...process.env, BACKUP_ENCRYPTION_KEY: encryptionKey },
    );
  } finally {
    await unlink(rawDumpPath).catch(() => {});
  }

  const encDumpBuf = await readFile(encDumpPath);
  const dbEncSha256 = sha256Buffer(encDumpBuf);

  // 3. MinIO / S3 Object Storage Backup (optional jika s3Config disediakan)
  let storageSummary = {
    included: false,
    offSite: false,
    bucket: null,
    objectCount: 0,
    bundleFile: null,
    bundleSha256: null,
    objects: [],
  };

  if (s3Config?.endpoint && s3Config?.bucket && s3Config?.accessKey && s3Config?.secretKey) {
    const s3 = new S3Client({
      endpoint: s3Config.endpoint,
      region: s3Config.region || 'us-east-1',
      credentials: {
        accessKeyId: s3Config.accessKey,
        secretAccessKey: s3Config.secretKey,
      },
      forcePathStyle: s3Config.forcePathStyle !== false,
    });

    const objectsPayload = [];
    const objectsManifest = [];
    let continuationToken;

    do {
      const listRes = await s3.send(
        new ListObjectsV2Command({
          Bucket: s3Config.bucket,
          ContinuationToken: continuationToken,
        }),
      );
      for (const item of listRes.Contents ?? []) {
        if (!item.Key) continue;
        const objRes = await s3.send(
          new GetObjectCommand({ Bucket: s3Config.bucket, Key: item.Key }),
        );
        const bodyBuf = await streamToBuffer(objRes.Body);
        const sha256 = sha256Buffer(bodyBuf);
        objectsManifest.push({
          key: item.Key,
          sizeBytes: bodyBuf.length,
          contentType: objRes.ContentType || 'application/octet-stream',
          sha256,
        });
        objectsPayload.push({
          key: item.Key,
          contentType: objRes.ContentType || 'application/octet-stream',
          sha256,
          dataBase64: bodyBuf.toString('base64'),
        });
      }
      continuationToken = listRes.IsTruncated ? listRes.NextContinuationToken : undefined;
    } while (continuationToken);

    const rawBundlePath = resolve(outputDir, 'storage-bundle.json.tmp');
    const encBundlePath = resolve(outputDir, 'storage-bundle.json.enc');
    await writeFile(rawBundlePath, JSON.stringify({ bucket: s3Config.bucket, objects: objectsPayload }));

    try {
      await runProcess(
        'openssl',
        [
          'enc',
          '-aes-256-cbc',
          '-pbkdf2',
          '-iter',
          '200000',
          '-salt',
          '-in',
          rawBundlePath,
          '-out',
          encBundlePath,
          '-pass',
          'env:BACKUP_ENCRYPTION_KEY',
        ],
        { ...process.env, BACKUP_ENCRYPTION_KEY: encryptionKey },
      );
    } finally {
      await unlink(rawBundlePath).catch(() => {});
    }

    const encBundleBuf = await readFile(encBundlePath);
    storageSummary = {
      included: true,
      offSite: false,
      note: 'Backup MinIO lokal pada mesin yang sama BUKAN off-site backup produksi (OPEN-01/OPEN-07).',
      bucket: s3Config.bucket,
      objectCount: objectsManifest.length,
      bundleFile: 'storage-bundle.json.enc',
      bundleSha256: sha256Buffer(encBundleBuf),
      objects: objectsManifest,
    };
  }

  const manifest = {
    version: '1.0',
    createdAt: timestamp,
    offSite: false,
    encryption: {
      algorithm: 'aes-256-cbc',
      kdf: 'pbkdf2',
      iterations: 200000,
      keyStoredInBackup: false,
    },
    database: {
      sourceDatabaseName: dbName,
      appliedMigrationsCount: migrationsCount,
      file: 'database.dump.enc',
      sizeBytes: encDumpBuf.length,
      sha256: dbEncSha256,
      tableCounts,
    },
    storage: storageSummary,
  };

  await writeFile(resolve(outputDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
  const outputDir =
    process.env.BACKUP_OUTPUT_DIR ||
    resolve(repoRoot, `infra/backup/out/backup-${Date.now()}`);
  runLocalBackup({
    databaseUrl: process.env.DATABASE_URL,
    outputDir,
    encryptionKey: process.env.BACKUP_ENCRYPTION_KEY,
    s3Config: process.env.S3_ENDPOINT
      ? {
          endpoint: process.env.S3_ENDPOINT,
          region: process.env.S3_REGION || 'us-east-1',
          accessKey: process.env.S3_ACCESS_KEY,
          secretKey: process.env.S3_SECRET_KEY,
          bucket: process.env.S3_BUCKET,
          forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
        }
      : null,
  })
    .then((manifest) => {
      process.stdout.write(`${JSON.stringify({ ok: true, outputDir, manifest })}\n`);
    })
    .catch((err) => {
      process.stderr.write(`Backup failed: ${err?.message ?? err}\n`);
      process.exit(1);
    });
}
