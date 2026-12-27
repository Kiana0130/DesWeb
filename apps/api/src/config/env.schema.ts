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

function integerFromEnv(defaultValue: number, min: number, max: number, name: string) {
  return z.preprocess(
    (value) => {
      if (value === undefined) {
        return defaultValue;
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
      .number({ message: `${name} must be a valid integer between ${min} and ${max}` })
      .int(`${name} must be an integer`)
      .min(min, `${name} must be at least ${min}`)
      .max(max, `${name} must be at most ${max}`),
  );
}

function booleanFromEnv(defaultValue: boolean) {
  return z.preprocess((value) => {
    if (value === undefined) {
      return defaultValue;
    }
    if (typeof value === 'boolean') {
      return value;
    }
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (normalized === 'true' || normalized === '1') return true;
      if (normalized === 'false' || normalized === '0') return false;
    }
    return value;
  }, z.boolean());
}

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().trim().min(1, 'HOST must not be empty').default('127.0.0.1'),
  PORT: integerFromEnv(3000, 1, 65535, 'PORT'),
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
  DATABASE_URL: z
    .string({ message: 'DATABASE_URL is required' })
    .trim()
    .min(1, 'DATABASE_URL must not be empty')
    .refine(
      (raw) => {
        try {
          const parsed = new URL(raw);
          return (
            (parsed.protocol === 'postgresql:' || parsed.protocol === 'postgres:') &&
            parsed.hostname.length > 0 &&
            parsed.pathname.length > 1
          );
        } catch {
          return false;
        }
      },
      {
        message: 'DATABASE_URL must be a valid postgresql:// or postgres:// connection URI',
      },
    ),

  // Authentication & Rate Limiting
  JWT_SECRET: z
    .string({ message: 'JWT_SECRET is required' })
    .min(32, 'JWT_SECRET must be at least 32 characters long'),
  JWT_ACCESS_TTL_SECONDS: integerFromEnv(900, 60, 3600, 'JWT_ACCESS_TTL_SECONDS'),
  REFRESH_TOKEN_TTL_DAYS: integerFromEnv(14, 7, 14, 'REFRESH_TOKEN_TTL_DAYS'),
  LOGIN_RATE_LIMIT_TTL_SECONDS: integerFromEnv(60, 1, 3600, 'LOGIN_RATE_LIMIT_TTL_SECONDS'),
  LOGIN_RATE_LIMIT_MAX: integerFromEnv(20, 1, 1000, 'LOGIN_RATE_LIMIT_MAX'),

  // MinIO / S3-compatible Object Storage
  S3_ENDPOINT: z
    .string({ message: 'S3_ENDPOINT is required' })
    .trim()
    .refine(
      (raw) => {
        try {
          const parsed = new URL(raw);
          return VALID_ORIGIN_PROTOCOLS.has(parsed.protocol) && parsed.hostname.length > 0;
        } catch {
          return false;
        }
      },
      { message: 'S3_ENDPOINT must be a valid http:// or https:// URL' },
    ),
  S3_REGION: z.string().trim().min(1).default('us-east-1'),
  S3_ACCESS_KEY: z.string({ message: 'S3_ACCESS_KEY is required' }).trim().min(1),
  S3_SECRET_KEY: z.string({ message: 'S3_SECRET_KEY is required' }).trim().min(1),
  S3_BUCKET: z
    .string({ message: 'S3_BUCKET is required' })
    .trim()
    .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, 'S3_BUCKET must be a valid S3 bucket name'),
  S3_FORCE_PATH_STYLE: booleanFromEnv(true),
  S3_SIGNED_URL_TTL_SECONDS: integerFromEnv(900, 60, 86400, 'S3_SIGNED_URL_TTL_SECONDS'),
});

export type EnvConfig = z.infer<typeof envSchema>;
