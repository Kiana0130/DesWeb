/**
 * Local Encrypted Restore Tool (PostgreSQL 16 + MinIO Object Storage) — Cahaya Maspul (Fase 6A).
 *
 * Pengaman wajib:
 * - Menolak keras restore ke database utama/produksi! Nama database target WAJIB memuat
 *   "test", "disposable", atau "restore".
 * - Nama bucket MinIO target WAJIB memuat "test", "disposable", atau "restore".
 * - Memverifikasi SHA-256 sebelum dekripsi untuk mendeteksi korupsi/tampering.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = resolve(__dirname, '../..');
const apiPkgPath = resolve(repoRoot, 'apps/api/package.json');
const apiRequire = createRequire(apiPkgPath);

const { Pool } = apiRequire('pg');
const {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} = apiRequire('@aws-sdk/client-s3');

function runProcess(cmd, args, env, stdinText) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, {
      env,
      stdio: [stdinText !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => {
      stdout += c.toString();
    });
    child.stderr.on('data', (c) => {
      stderr += c.toString();
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolvePromise(stdout);
      else reject(new Error(`${cmd} exited with code ${code}: ${stderr.trim()}`));
    });
    if (stdinText !== undefined) {
      child.stdin.write(stdinText);
      child.stdin.end();
    }
  });
}

async function getPgServerMajorVersion(connectionString) {
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 });
  try {
    const res = await pool.query('SHOW server_version_num');
    const num = Number.parseInt(String(res.rows[0]?.server_version_num ?? '0'), 10);
    return Math.floor(num / 10000);
  } finally {
    await pool.end();
  }
}

async function getPgRestoreMajorVersion() {
  const out = await runProcess('pg_restore', ['--version'], process.env);
  const match = out.match(/(\d+)\./);
  return match ? Number.parseInt(match[1], 10) : 0;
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

export function assertSafeRestoreTargetDb(databaseUrl) {
  const parsed = new URL(databaseUrl);
  const dbName = parsed.pathname.replace(/^\//, '');
  if (!/(test|disposable|restore)/i.test(dbName)) {
    throw new Error(
      `DITOLAK: Database target "${dbName}" bukan database uji/disposable. Restore otomatis dilarang menyentuh database utama/produksi.`,
    );
  }
  return { parsed, dbName };
}

export function assertSafeRestoreTargetBucket(bucketName) {
  if (!/(test|disposable|restore)/i.test(bucketName)) {
    throw new Error(
      `DITOLAK: Bucket target "${bucketName}" bukan bucket uji/restore. Restore dilarang menimpa bucket utama.`,
    );
  }
}

export async function runLocalRestore({
  backupDir,
  targetDatabaseUrl,
  encryptionKey,
  targetS3Config,
}) {
  if (!backupDir) throw new Error('BACKUP_DIR wajib diisi.');
  if (!targetDatabaseUrl) throw new Error('TARGET_DATABASE_URL wajib diisi.');
  if (!encryptionKey) throw new Error('BACKUP_ENCRYPTION_KEY wajib diisi.');

  const { parsed, dbName } = assertSafeRestoreTargetDb(targetDatabaseUrl);

  const manifestRaw = await readFile(resolve(backupDir, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);

  // 1. Verifikasi SHA-256 dump database terenkripsi
  const encDumpPath = resolve(backupDir, manifest.database.file);
  const encDumpBuf = await readFile(encDumpPath);
  const actualDbSha = sha256Buffer(encDumpBuf);
  if (actualDbSha !== manifest.database.sha256) {
    throw new Error(
      `Checksum SHA-256 backup database tidak cocok! Expected=${manifest.database.sha256}, Actual=${actualDbSha}`,
    );
  }

  // 2. Dekripsi & pg_restore ke database target disposable
  const decryptedDumpPath = resolve(backupDir, `restore-${Date.now()}.dump.tmp`);
  try {
    await runProcess(
      'openssl',
      [
        'enc',
        '-d',
        '-aes-256-cbc',
        '-pbkdf2',
        '-iter',
        String(manifest.encryption?.iterations ?? 200000),
        '-in',
        encDumpPath,
        '-out',
        decryptedDumpPath,
        '-pass',
        'env:BACKUP_ENCRYPTION_KEY',
      ],
      { ...process.env, BACKUP_ENCRYPTION_KEY: encryptionKey },
    );

    const pgEnv = { ...process.env, PGPASSWORD: decodeURIComponent(parsed.password) };
    const [serverMajor, clientMajor] = await Promise.all([
      getPgServerMajorVersion(targetDatabaseUrl),
      getPgRestoreMajorVersion(),
    ]);

    if (clientMajor >= 17 && serverMajor > 0 && serverMajor < 17) {
      // pg_dump 17+ menyisipkan `SET transaction_timeout = 0;` yang belum dikenal PostgreSQL 16.
      const rawSql = await runProcess(
        'pg_restore',
        ['--no-owner', '--no-acl', '-f', '-', decryptedDumpPath],
        pgEnv,
      );
      const pg16CompatibleSql = rawSql.replace(/^SET transaction_timeout = 0;\r?\n/gm, '');
      await runProcess(
        'psql',
        [
          '-v',
          'ON_ERROR_STOP=1',
          '-h',
          parsed.hostname,
          '-p',
          parsed.port || '5432',
          '-U',
          decodeURIComponent(parsed.username),
          '-d',
          dbName,
        ],
        pgEnv,
        pg16CompatibleSql,
      );
    } else {
      await runProcess(
        'pg_restore',
        [
          '--no-owner',
          '--no-acl',
          '--exit-on-error',
          '-h',
          parsed.hostname,
          '-p',
          parsed.port || '5432',
          '-U',
          decodeURIComponent(parsed.username),
          '-d',
          dbName,
          decryptedDumpPath,
        ],
        pgEnv,
      );
    }
  } finally {
    await unlink(decryptedDumpPath).catch(() => {});
  }

  // 3. Restore Object Storage (jika backup storage tersedia & targetS3Config diisi)
  let restoredObjects = 0;
  if (manifest.storage?.included && targetS3Config?.bucket) {
    assertSafeRestoreTargetBucket(targetS3Config.bucket);
    const encBundlePath = resolve(backupDir, manifest.storage.bundleFile);
    const encBundleBuf = await readFile(encBundlePath);
    const actualBundleSha = sha256Buffer(encBundleBuf);
    if (actualBundleSha !== manifest.storage.bundleSha256) {
      throw new Error('Checksum SHA-256 backup Object Storage tidak cocok!');
    }

    const decryptedBundlePath = resolve(backupDir, `storage-restore-${Date.now()}.json.tmp`);
    let bundle;
    try {
      await runProcess(
        'openssl',
        [
          'enc',
          '-d',
          '-aes-256-cbc',
          '-pbkdf2',
          '-iter',
          String(manifest.encryption?.iterations ?? 200000),
          '-in',
          encBundlePath,
          '-out',
          decryptedBundlePath,
          '-pass',
          'env:BACKUP_ENCRYPTION_KEY',
        ],
        { ...process.env, BACKUP_ENCRYPTION_KEY: encryptionKey },
      );
      bundle = JSON.parse(await readFile(decryptedBundlePath, 'utf8'));
    } finally {
      await unlink(decryptedBundlePath).catch(() => {});
    }

    const s3 = new S3Client({
      endpoint: targetS3Config.endpoint,
      region: targetS3Config.region || 'us-east-1',
      credentials: {
        accessKeyId: targetS3Config.accessKey,
        secretAccessKey: targetS3Config.secretKey,
      },
      forcePathStyle: targetS3Config.forcePathStyle !== false,
    });

    try {
      await s3.send(new HeadBucketCommand({ Bucket: targetS3Config.bucket }));
    } catch {
      await s3.send(new CreateBucketCommand({ Bucket: targetS3Config.bucket }));
    }

    for (const obj of bundle.objects ?? []) {
      const bodyBuf = Buffer.from(obj.dataBase64, 'base64');
      if (sha256Buffer(bodyBuf) !== obj.sha256) {
        throw new Error(`Checksum objek "${obj.key}" korup sebelum upload restore.`);
      }
      await s3.send(
        new PutObjectCommand({
          Bucket: targetS3Config.bucket,
          Key: obj.key,
          Body: bodyBuf,
          ContentType: obj.contentType,
        }),
      );
      // Verifikasi integritas pasca-upload
      const verifyRes = await s3.send(
        new GetObjectCommand({ Bucket: targetS3Config.bucket, Key: obj.key }),
      );
      const verifyBuf = await streamToBuffer(verifyRes.Body);
      if (sha256Buffer(verifyBuf) !== obj.sha256) {
        throw new Error(`Verifikasi SHA-256 pasca-restore gagal untuk objek "${obj.key}".`);
      }
      restoredObjects++;
    }
  }

  return {
    ok: true,
    targetDatabase: dbName,
    databaseChecksumVerified: true,
    storageChecksumVerified: Boolean(manifest.storage?.included),
    restoredObjects,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
  runLocalRestore({
    backupDir: process.env.BACKUP_DIR,
    targetDatabaseUrl: process.env.TARGET_DATABASE_URL,
    encryptionKey: process.env.BACKUP_ENCRYPTION_KEY,
    targetS3Config: process.env.TARGET_S3_BUCKET
      ? {
          endpoint: process.env.S3_ENDPOINT,
          region: process.env.S3_REGION || 'us-east-1',
          accessKey: process.env.S3_ACCESS_KEY,
          secretKey: process.env.S3_SECRET_KEY,
          bucket: process.env.TARGET_S3_BUCKET,
          forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
        }
      : null,
  })
    .then((res) => process.stdout.write(`${JSON.stringify(res)}\n`))
    .catch((err) => {
      process.stderr.write(`Restore failed: ${err?.message ?? err}\n`);
      process.exit(1);
    });
}
