import { z } from 'zod';

const VALID_ORIGIN_PROTOCOLS = new Set(['http:', 'https:']);

export function parseCorsOrigins(raw: string): string[] {
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

function isValidExplicitOrigin(value: string): boolean {
  if (value === '*') {
    return false;
  }

  try {
    const parsed = new URL(value);
    return (
      VALID_ORIGIN_PROTOCOLS.has(parsed.protocol) &&
      parsed.origin === value &&
      parsed.pathname === '/'
    );
  } catch {
    return false;
  }
}

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().trim().min(1, 'HOST must not be empty').default('127.0.0.1'),
  PORT: z.preprocess(
    (value) => {
      if (value === undefined) {
        return 3000;
      }
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!/^\d+$/.test(trimmed)) {
          return Number.NaN;
        }
        return Number(trimmed);
      }
      return value;
    },
    z
      .number({ message: 'PORT must be a valid integer between 1 and 65535' })
      .int('PORT must be an integer')
      .min(1, 'PORT must be at least 1')
      .max(65535, 'PORT must be at most 65535'),
  ),
  CORS_ORIGINS: z
    .string({ message: 'CORS_ORIGINS is required' })
    .trim()
    .min(1, 'CORS_ORIGINS must contain at least one explicit origin')
    .refine(
      (raw) => {
        const origins = parseCorsOrigins(raw);
        return origins.length > 0 && origins.every(isValidExplicitOrigin);
      },
      {
        message:
          'CORS_ORIGINS must be a comma-separated list of explicit http/https origins (wildcard "*" is not allowed)',
      },
    ),
});

export type EnvConfig = z.infer<typeof envSchema>;
