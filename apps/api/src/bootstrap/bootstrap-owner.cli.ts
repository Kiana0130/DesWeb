import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';

import {
  bootstrapInitialOwner,
  OwnerAlreadyExistsError,
} from './bootstrap-owner.service.js';

function loadLocalEnvIfPresent(): void {
  const envPath = resolve(import.meta.dirname, '../../.env');
  if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
  }
}

async function promptVisible(question: string): Promise<string> {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

async function promptHidden(question: string): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error('Password harus dimasukkan secara interaktif melalui terminal (TTY).');
  }

  return new Promise<string>((resolvePromise, rejectPromise) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    let value = '';

    stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const cleanup = (): void => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
    };

    const onData = (chunk: string): void => {
      for (const ch of chunk) {
        if (ch === '\u0003') {
          cleanup();
          stdout.write('\n');
          rejectPromise(new Error('Dibatalkan oleh pengguna.'));
          return;
        }
        if (ch === '\r' || ch === '\n') {
          cleanup();
          stdout.write('\n');
          resolvePromise(value);
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        value += ch;
      }
    };

    stdin.on('data', onData);
  });
}

async function main(): Promise<void> {
  // Tolak password atau input melalui argumen command-line.
  if (process.argv.slice(2).length > 0) {
    process.stderr.write(
      JSON.stringify({
        event: 'owner_bootstrap_rejected',
        message:
          'Argumen CLI tidak diperbolehkan. Jalankan `npm run bootstrap:owner` secara interaktif tanpa meneruskan password melalui argumen.',
        timestamp: new Date().toISOString(),
      }) + '\n',
    );
    process.exit(1);
  }

  loadLocalEnvIfPresent();

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    process.stderr.write(
      JSON.stringify({
        event: 'owner_bootstrap_failed',
        message: 'DATABASE_URL wajib dikonfigurasi di environment atau apps/api/.env.',
        timestamp: new Date().toISOString(),
      }) + '\n',
    );
    process.exit(1);
  }

  const username = await promptVisible('Username OWNER (lowercase): ');
  const fullName = await promptVisible('Nama lengkap OWNER: ');
  const password = await promptHidden('Password OWNER (min. 8 karakter): ');
  const confirmPassword = await promptHidden('Konfirmasi password OWNER: ');

  if (password !== confirmPassword) {
    process.stderr.write(
      JSON.stringify({
        event: 'owner_bootstrap_failed',
        message: 'Konfirmasi password tidak cocok.',
        timestamp: new Date().toISOString(),
      }) + '\n',
    );
    process.exit(1);
  }

  const result = await bootstrapInitialOwner(databaseUrl, {
    username,
    fullName,
    password,
  });

  process.stdout.write(
    JSON.stringify({
      event: 'owner_bootstrapped',
      ownerId: result.ownerId,
      username: result.username,
      fullName: result.fullName,
      role: result.role,
      storeSettingsCreated: result.storeSettingsCreated,
      timestamp: new Date().toISOString(),
    }) + '\n',
  );
}

main().catch((error: unknown) => {
  const isDuplicate = error instanceof OwnerAlreadyExistsError;
  process.stderr.write(
    JSON.stringify({
      event: isDuplicate ? 'owner_bootstrap_skipped_exists' : 'owner_bootstrap_failed',
      message: error instanceof Error ? error.message : 'Unexpected bootstrap error',
      timestamp: new Date().toISOString(),
    }) + '\n',
  );
  process.exit(1);
});
